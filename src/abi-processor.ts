import { Address, beginCell, Builder, Cell, Dictionary, ExternalAddress, Slice } from '@ton/core';
import {
    DynamicCtx,
    packToBuilderDynamic,
    unpackFromSliceDynamic,
    renderTy,
    generateTypeScriptFileForContract,
    type ContractABI,
} from '@ton/tolk-abi-to-typescript';
import type { Result } from '@ton-community/tlb-runtime';

import { DataFormat, type CellData, type DecodeChoice } from './processor-types';
import { abiByteChains, decodeAbiChains, encodeAbiChain } from './abi-byte-chain';
import { readBocRoots } from './boc';
import { abiFormSchema } from './editor/abi-form-schema';
import type { FormSchema } from './editor/form-schema';

class HydrationLimitError extends Error {}

function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object');
    return value as Record<string, unknown>;
}

// Convert addresses before JSON.stringify calls Address.toJSON
function jsonValue(value: unknown): unknown {
    if (value === undefined) return null;
    if (typeof value === 'bigint') return value.toString();
    if (value instanceof Address) return value.toRawString();
    if (value instanceof ExternalAddress) return { $external: [value.bits, value.value.toString()] };
    if (value instanceof Cell) return { $cell: value.toBoc().toString('base64') };
    if (value instanceof Slice) return { $slice: value.asCell().toBoc().toString('base64') };
    if (value instanceof Builder) return { $builder: value.endCell().toBoc().toString('base64') };
    if (value instanceof Dictionary) return { $dict: Array.from(value, ([k, v]) => [jsonValue(k), jsonValue(v)]) };
    if (Array.isArray(value)) return value.map(jsonValue);
    if (value && typeof value === 'object')
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, jsonValue(v)]));
    return value;
}

export class AbiProcessor {
    readonly ctx: DynamicCtx;
    readonly abi: ContractABI;
    readonly compiled: Result<DynamicCtx>;
    choices: DecodeChoice<unknown>[] = [];
    defaultChoice = -1;
    private selectedType?: number;
    private boc = '';
    private data = '{}';
    private cell?: Cell;
    readonly roots: number[];

    constructor(readonly source: string) {
        this.abi = JSON.parse(source);
        if ((this.abi as ContractABI & { abi_schema_version?: string }).abi_schema_version !== '1.0')
            throw new Error('Expected a Tolk ABI 1.0 document');
        this.ctx = new DynamicCtx(this.abi);
        const candidates = [
            ...this.abi.incoming_messages.map((m) => m.body_ty_idx),
            ...this.abi.incoming_external.map((m) => m.body_ty_idx),
            this.abi.storage.storage_ty_idx,
            this.abi.storage.storage_at_deployment_ty_idx,
        ].filter((i): i is number => i !== undefined);
        this.roots = [
            ...new Set(
                candidates.length
                    ? candidates
                    : this.abi.declarations
                          .filter((d) => !('type_params' in d) || !d.type_params?.length)
                          .map((d) => d.ty_idx),
            ),
        ];
        if (!this.roots.length) throw new Error('ABI has no message or storage types to decode');
        for (const index of this.roots) this.ctx.symbols.tyByIdx(index);
        this.selectedType = this.roots.length === 1 ? this.roots[0] : undefined;
        this.compiled = { success: true, value: this.ctx };
    }

    get state(): CellData {
        return { schema: this.source, boc: this.boc, data: this.data, bocFormat: DataFormat.base64 };
    }

    private result(action: () => void): Result<CellData> {
        try {
            action();
            return { success: true, value: this.state };
        } catch (error) {
            return { success: false, error: error instanceof Error ? error : new Error(String(error)) };
        }
    }

    updateBoc(boc: string): Result<CellData> {
        this.boc = boc;
        this.choices = [];
        this.defaultChoice = -1;
        this.cell = undefined;
        return this.result(() => {
            if (!boc.trim()) {
                this.data = '{}';
                this.choices = this.roots.map((index) => ({
                    root: String(index),
                    label: renderTy(this.ctx.symbols, index),
                    args: [],
                }));
                this.defaultChoice = this.choices.findIndex((choice) => Number(choice.root) === this.selectedType);
                return;
            }
            const cells = readBocRoots(boc);
            if (cells.length !== 1) throw new Error('Decoding requires a single root cell');
            this.cell = cells[0];
            const errors: string[] = [];
            for (const index of this.roots) {
                try {
                    const slice = this.cell.beginParse();
                    const value: unknown = unpackFromSliceDynamic(this.ctx, index, slice);
                    slice.endParse();
                    const chains = abiByteChains(this.ctx, index);
                    if (Array.from(chains.values()).some((spec) => spec.kind === 'chunks')) {
                        // Repack the root to detect trailing data in referenced chunks
                        const builder = beginCell();
                        packToBuilderDynamic(this.ctx, index, value, builder);
                        if (!builder.endCell().equals(this.cell)) throw new Error('Unexpected data in a byte chain');
                    }
                    this.choices.push({
                        root: String(index),
                        label: renderTy(this.ctx.symbols, index),
                        args: [],
                        value: decodeAbiChains(chains, value),
                    });
                } catch (error) {
                    errors.push(`${renderTy(this.ctx.symbols, index)}: ${String(error)}`);
                }
            }
            if (!this.choices.length) throw new Error(errors.join('\n'));
            this.defaultChoice = Math.max(
                0,
                this.choices.findIndex((c) => Number(c.root) === this.selectedType),
            );
            const choice = this.choices[this.defaultChoice];
            this.selectedType = Number(choice.root);
            this.data = JSON.stringify(jsonValue(choice.value), null, 2);
        });
    }

    selectChoice(index: number, _args: number[] = []): Result<CellData> {
        return this.result(() => {
            const choice = this.choices[index];
            if (!choice) throw new Error('Select a matching ABI type');
            this.defaultChoice = index;
            this.selectedType = Number(choice.root);
            if (Object.hasOwn(choice, 'value')) this.data = JSON.stringify(jsonValue(choice.value), null, 2);
        });
    }

    private hydrate(index: number, value: unknown, budget: { remaining: number }, depth = 0): unknown {
        if (--budget.remaining < 0) throw new HydrationLimitError('ABI value conversion exceeds 10000 steps');
        if (depth > 256) throw new Error('ABI value nesting exceeds 256 levels');
        const ty = this.ctx.symbols.tyByIdx(index);
        const next = (i: number, v: unknown) => this.hydrate(i, v, budget, depth + 1);
        switch (ty.kind) {
            case 'int':
            case 'intN':
            case 'uintN':
            case 'varintN':
            case 'varuintN':
            case 'coins':
                if (typeof value === 'number' && !Number.isSafeInteger(value))
                    throw new Error('Use a decimal string for integers outside the safe JSON range');
                if ((typeof value !== 'number' && typeof value !== 'string') || !/^-?\d+$/.test(String(value)))
                    throw new Error('Expected an integer or decimal string');
                return BigInt(value);
            case 'address':
            case 'addressOpt':
            case 'addressAny':
                if (value === null || value === 'none') return value;
                if (typeof value === 'string') return Address.parse(value);
                return this.external(value);
            case 'addressExt':
                return this.external(value);
            case 'cell':
                return Cell.fromBase64(String(object(value).$cell));
            case 'bitsN': {
                const encoded = String(object(value).$slice);
                if (encoded.startsWith('hex:')) throw new Error(`Enter ${ty.n} bits in hex`);
                return Cell.fromBase64(encoded).beginParse();
            }
            case 'slice':
            case 'remaining':
                return Cell.fromBase64(String(object(value).$slice)).beginParse();
            case 'builder':
                return Cell.fromBase64(String(object(value).$builder)).asBuilder();
            case 'nullable':
                return value === null ? null : next(ty.inner_ty_idx, value);
            case 'cellOf':
                return { ...object(value), ref: next(ty.inner_ty_idx, object(value).ref) };
            case 'arrayOf':
            case 'lispListOf':
                if (!Array.isArray(value)) throw new Error('Expected an array');
                return value.map((v) => next(ty.inner_ty_idx, v));
            case 'tensor':
            case 'shapedTuple':
                if (!Array.isArray(value)) throw new Error('Expected a tuple');
                return value.map((v, i) => next(ty.items_ty_idx[i], v));
            case 'StructRef': {
                const result = { ...object(value) };
                const chains = depth === 0 ? abiByteChains(this.ctx, index) : undefined;
                for (const f of this.ctx.symbols.structFieldsOf(index, false)) {
                    const spec = chains?.get(f.name);
                    result[f.name] = spec
                        ? encodeAbiChain(result[f.name], f.name, spec)
                        : next(f.ty_idx, result[f.name]);
                }
                return result;
            }
            case 'AliasRef':
                return next(this.ctx.symbols.aliasTargetOf(index).ty_idx, value);
            case 'EnumRef':
                return next(this.ctx.symbols.getEnum(ty.enum_name).encoded_as_ty_idx, value);
            case 'mapKV': {
                const entries = object(value).$dict;
                if (!Array.isArray(entries)) throw new Error('Expected $dict entries');
                const dict = Dictionary.empty();
                for (const [k, v] of entries) dict.set(next(ty.key_ty_idx, k) as bigint, next(ty.value_ty_idx, v));
                return dict;
            }
            case 'union': {
                if (value === null) return null;
                const obj = object(value);
                // Let the ABI codec check each variant while preserving its `$` label
                for (const variant of ty.variants) {
                    for (const wrapped of [false, true]) {
                        if (wrapped && !Object.hasOwn(obj, 'value') && obj.$ !== 'void') continue;
                        try {
                            const converted = next(variant.variant_ty_idx, wrapped ? obj.value : value);
                            const candidate = wrapped ? { ...obj, value: converted } : converted;
                            packToBuilderDynamic(this.ctx, index, candidate, beginCell());
                            return candidate;
                        } catch (error) {
                            if (error instanceof HydrationLimitError) throw error;
                            /* Try the next variant */
                        }
                    }
                }
                throw new Error(`Invalid value for ABI union ${renderTy(this.ctx.symbols, index)}`);
            }
            case 'void':
                return undefined;
            default:
                return value;
        }
    }

    private external(value: unknown) {
        const raw = object(value).$external;
        if (!Array.isArray(raw)) throw new Error('Expected $external: [bits, decimal address]');
        return new ExternalAddress(BigInt(raw[1]), Number(raw[0]));
    }

    updateData(data: string): Result<CellData> {
        this.data = data;
        return this.result(() => {
            const parsed: unknown = JSON.parse(data);
            if (this.selectedType === undefined) {
                const label = parsed && typeof parsed === 'object' && '$' in parsed ? parsed.$ : undefined;
                this.selectedType = this.roots.find((i) => renderTy(this.ctx.symbols, i) === label);
            }
            if (this.selectedType === undefined) throw new Error('Select an ABI root type before encoding');
            const builder = beginCell();
            const value = this.hydrate(this.selectedType, parsed, { remaining: 10000 });
            packToBuilderDynamic(this.ctx, this.selectedType, value, builder);
            this.cell = builder.endCell();
            const decoded = this.updateBoc(this.cell.toBoc().toString('base64'));
            this.data = data;
            if (!decoded.success) throw decoded.error;
        });
    }

    formSchema(): FormSchema {
        return this.selectedType === undefined ? {} : abiFormSchema(this.ctx, this.selectedType);
    }

    async toTLB(): Promise<string> {
        const { abiToTLB } = await import('@ton-community/tlb-runtime/tolk-abi');
        // Remove the duplicate declaration because tlbc defines SnakeString
        return abiToTLB(JSON.parse(this.source)).replace(/^string#_ tail:Any = SnakeString;\r?\n?/m, '');
    }

    contractWrapper(): string {
        return generateTypeScriptFileForContract(this.abi, '');
    }
}
