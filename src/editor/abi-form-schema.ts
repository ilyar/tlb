import { renderTy, type DynamicCtx } from '@ton/tolk-abi-to-typescript';

import { abiByteChains } from '../abi-byte-chain';
import type { FormSchema } from './form-schema';

// Unknown representations stay editable as JSON rather than guessing their wire type.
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
                // Struct unions use each structure's native `$` discriminator.
                if (ty.variants.every((v) => ctx.symbols.tyByIdx(v.variant_ty_idx).kind === 'StructRef'))
                    node.oneOf = ty.variants.map((v) => next(v.variant_ty_idx));
                break;
            case 'nullable':
                node.oneOf = [next(ty.inner_ty_idx), { type: 'null', constructorLabel: 'null' }];
                break;
            case 'bool':
                node.type = 'boolean';
                break;
            case 'string':
                node.type = 'string';
                node.description = 'SnakeString';
                break;
            case 'int':
            case 'intN':
            case 'uintN':
            case 'varintN':
            case 'varuintN':
            case 'coins':
                node.type = 'string';
                node.pattern = '^-?[0-9]+$';
                if (ty.kind === 'uintN' && ty.n === 256) {
                    node['x-tlb-type'] = 'bigint';
                    node.bitWidth = ty.n;
                }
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
                break;
        }
        return ref;
    }
    return { ...field(root), definitions };
}
