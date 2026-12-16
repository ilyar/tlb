import { renderTy, type DynamicCtx } from '@ton/tolk-abi-to-typescript';

import { abiByteChains } from '../abi-byte-chain';
import type { FormSchema } from './form-schema';

// Use JSON for types the form cannot display
export function abiFormSchema(ctx: DynamicCtx, root: number): FormSchema {
    const definitions: Record<string, FormSchema> = {};
    function field(index: number, depth = 0): FormSchema {
        const key = String(index);
        const ref = { $ref: '#/definitions/' + key };
        if (definitions[key]) return ref;
        if (depth > 64 || Object.keys(definitions).length >= 1000) return {};
        const ty = ctx.symbols.tyByIdx(index);
        const compound = ['union', 'nullable', 'cellOf', 'arrayOf', 'lispListOf', 'tensor', 'shapedTuple', 'mapKV'];
        const node: FormSchema = { title: compound.includes(ty.kind) ? ty.kind : renderTy(ctx.symbols, index) };
        definitions[key] = node;
        const next = (i: number) => field(i, depth + 1);
        switch (ty.kind) {
            case 'StructRef': {
                node.type = 'object';
                node.discriminator = '$';
                node.constructorLabel = ty.struct_name;
                const fields = ctx.symbols.structFieldsOf(index, false);
                node.properties = { $: { const: ty.struct_name } };
                node.required = ['$', ...fields.map((f) => f.name)];
                const chains = index === root ? abiByteChains(ctx, index) : undefined;
                for (const f of fields) {
                    const spec = chains?.get(f.name);
                    node.properties[f.name] = spec
                        ? { type: 'string', title: renderTy(ctx.symbols, f.ty_idx), byteLength: spec.size }
                        : f.uLabelTyIdx === undefined
                          ? next(f.ty_idx)
                          : {};
                }
                break;
            }
            case 'AliasRef': {
                const target = ctx.symbols.aliasTargetOf(index);
                if (target.uLabelTyIdx !== undefined) break;
                const targetRef = next(target.ty_idx);
                Object.assign(node, definitions[String(target.ty_idx)] ?? targetRef, { title: ty.alias_name });
                break;
            }
            case 'union':
                node.oneOf = ty.variants.map(({ variant_ty_idx: i }) => {
                    const variant = ctx.symbols.tyByIdx(i);
                    const child = next(i);
                    const resolved = definitions[String(i)];
                    if (variant.kind === 'StructRef' || resolved?.discriminator === '$') return child;
                    if (variant.kind === 'nullLiteral') return { type: 'null', constructorLabel: 'null' };
                    const label = resolved?.cellOf ? 'Cell' : renderTy(ctx.symbols, i);
                    const properties: Record<string, FormSchema> = { $: { const: label } };
                    if (variant.kind !== 'void') properties.value = child;
                    return {
                        type: 'object',
                        discriminator: '$',
                        constructorLabel: label,
                        properties,
                        required: Object.keys(properties),
                    };
                });
                break;
            case 'nullable':
                node.oneOf = [
                    { ...next(ty.inner_ty_idx), constructorLabel: 'some' },
                    { type: 'null', constructorLabel: 'none' },
                ];
                break;
            case 'cellOf':
                node.cellOf = next(ty.inner_ty_idx);
                break;
            case 'bitsN':
                node.sliceBits = ty.n;
                break;
            case 'bool':
                node.type = 'boolean';
                break;
            case 'string':
                node.type = 'string';
                node.description = 'SnakeString';
                break;
            case 'intN':
            case 'uintN': {
                if (ty.n <= 32) {
                    const signed = ty.kind === 'intN';
                    node.type = 'integer';
                    node.minimum = signed ? -(2 ** (ty.n - 1)) : 0;
                    node.maximum = 2 ** (ty.n - Number(signed)) - 1;
                    node.decimalString = true;
                } else {
                    node.type = 'string';
                    node['x-tlb-type'] = 'bigint';
                    node.bitWidth = ty.n;
                }
                break;
            }
            case 'int':
            case 'varintN':
            case 'varuintN':
            case 'coins':
                node.type = 'string';
                node.pattern = '^-?[0-9]+$';
                break;
            case 'EnumRef':
                Object.assign(node, { type: 'string', pattern: '^-?[0-9]+$' });
                break;
            case 'cell':
                node.type = 'string';
                node['x-tlb-type'] = 'Cell';
                break;
            case 'address':
                node.type = 'string';
                node.rawAddress = true;
                break;
            case 'addressOpt':
                node.oneOf = [
                    { type: 'string', title: 'address', rawAddress: true, constructorLabel: 'some' },
                    { type: 'null', constructorLabel: 'none' },
                ];
                break;
        }
        return ref;
    }
    return { ...field(root), definitions };
}
