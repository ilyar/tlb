import { BitReader, BitString } from '@ton/core';
import type { TLBRuntime } from '@ton-community/tlb-runtime';
import { resolveTypeGraph, type ResolvedTypeGraph } from '@ton-community/tlb-runtime/dist/type-graph';

const chunkSize = 127;

export function byteChainCells(size: number) {
    return Math.max(1, Math.ceil(size / chunkSize));
}

type Chain =
    | { kind: 'ByteChain_last'; data: BitString | string }
    | { kind: 'ByteChain_more'; data: BitString | string; next: Chain };

export function decodeByteChain(chain: Chain, format?: 'hex'): string;
export function decodeByteChain(chain: Chain, format: 'uint8array'): Uint8Array;
export function decodeByteChain(chain: Chain, format = 'hex'): string | Uint8Array {
    const chunks: Buffer[] = [];
    for (;;) {
        const { data } = chain;
        chunks.push(typeof data === 'string' ? Buffer.from(data) : new BitReader(data).loadBuffer(data.length / 8));
        if (chain.kind === 'ByteChain_last') break;
        chain = chain.next;
    }
    const bytes = Buffer.concat(chunks);
    return format === 'hex' ? bytes.toString('hex') : new Uint8Array(bytes);
}

export function encodeByteChain(value: string | Uint8Array): Chain {
    if (typeof value === 'string' && (value.length % 2 || /[^0-9a-f]/i.test(value)))
        throw new Error('Expected pairs of hexadecimal digits');
    const bytes = typeof value === 'string' ? Buffer.from(value, 'hex') : Buffer.from(value);
    let offset = (byteChainCells(bytes.length) - 1) * chunkSize;
    const tail = bytes.length - offset;
    let chain: Chain = { kind: 'ByteChain_last', data: new BitString(bytes, offset * 8, tail * 8) };
    while (offset > 0) {
        offset -= chunkSize;
        chain = { kind: 'ByteChain_more', data: new BitString(bytes, offset * 8, chunkSize * 8), next: chain };
    }
    return chain;
}

// Match the layout because other schemas can reuse the ByteChain name
export function byteChainFields<T>(runtime: TLBRuntime<T>, graph?: ResolvedTypeGraph) {
    const fields = new Map<string, Map<string, number>>();
    const types = runtime.getTypes();
    const declarations = types.get('ByteChain')?.constructors.map((c) => c.declaration.replace(/\s/g, ''));
    if (declarations?.length !== 2) return fields;
    const counted =
        declarations.includes('last$_{m:#}{m<=127}data:(bits(m*8))=ByteChainm1;') &&
        declarations.includes('more$_{m:#}{n:#}{1<=m}data:bits1016next:^(ByteChainm(n+1))=ByteChain(m+127)(n+2);');
    // Older share links use ByteChain with one argument
    const legacy =
        declarations.includes('last$_{n:#}{n<=127}data:(bits(n*8))=ByteChainn;') &&
        declarations.includes('more$_{n:#}{n>0}data:bits1016next:^(ByteChainn)=ByteChain(n+127);');
    if (!counted && !legacy) return fields;
    graph ??= resolveTypeGraph(types, runtime.lastTypeName, {}, runtime.config.autoText);
    for (const type of graph.types.values()) {
        for (const variant of type.variants) {
            if (!variant.kind) continue;
            for (const field of variant.fields) {
                const match = /^\^\(ByteChain (\d+)(?: (\d+))?\)$/.exec(field.tlbType);
                if (!match || counted !== (match[2] !== undefined)) continue;
                if (counted && Number(match[2]) !== byteChainCells(Number(match[1]))) continue;
                if (!fields.has(variant.kind)) fields.set(variant.kind, new Map());
                fields.get(variant.kind)!.set(field.name, Number(match[1]));
            }
        }
    }
    return fields;
}

export function mapByteChains(
    fields: ReturnType<typeof byteChainFields>,
    value: unknown,
    direction: 'decode' | 'encode',
) {
    if (!fields.size || !value || typeof value !== 'object' || !('kind' in value) || typeof value.kind !== 'string')
        return value;
    const sizes = fields.get(value.kind);
    if (!sizes) return value;
    const result: Record<string, unknown> = { ...value };
    for (const [name, size] of sizes) {
        const item = result[name];
        if (direction === 'decode') {
            result[name] = decodeByteChain(item as Chain);
        } else if (typeof item === 'string' || item instanceof Uint8Array) {
            if (typeof item === 'string' && item.startsWith('base64:')) throw new Error(`${name} must be valid Base64`);
            if (item.length !== size * (typeof item === 'string' ? 2 : 1))
                throw new Error(`${name} must contain ${size} bytes`);
            result[name] = encodeByteChain(item);
        }
    }
    return result;
}
