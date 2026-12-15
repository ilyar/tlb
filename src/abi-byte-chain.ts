import { beginCell, Cell, Slice } from '@ton/core';
import type { DynamicCtx } from '@ton/tolk-abi-to-typescript';

// Cell<Chunk<...>> ends in Cell<bitsN>. Only collapse complete, byte-aligned chains.
function chainSize({ symbols }: DynamicCtx, index: number) {
    const seen = new Set<number>();
    let bytes = 0;
    let inCell = false;
    while (!seen.has(index) && seen.size < 256) {
        seen.add(index);
        const ty = symbols.tyByIdx(index);
        if (ty.kind === 'AliasRef') {
            index = symbols.aliasTargetOf(index).ty_idx;
            continue;
        }
        if (!inCell) {
            if (ty.kind !== 'cellOf') return;
            index = ty.inner_ty_idx;
            inCell = true;
            continue;
        }
        if (ty.kind === 'bitsN' && bytes && ty.n > 0 && ty.n <= 1016 && ty.n % 8 === 0) return bytes + ty.n / 8;
        if (ty.kind !== 'StructRef' || ty.struct_name !== 'Chunk') return;
        inCell = false;
        const fields = symbols.structFieldsOf(index, false);
        if (fields.length !== 2 || fields[0].name !== 'data' || fields[1].name !== 'next') return;
        const bits = symbols.tyByIdx(fields[0].ty_idx);
        if (bits.kind !== 'bitsN' || bits.n !== 1016) return;
        bytes += 127;
        index = fields[1].ty_idx;
    }
}

type ByteField = { kind: 'chunks'; size: number } | { kind: 'cell'; size: number | null };

// Only plain cell aliases opt into the playground's binary editor.
function byteField(ctx: DynamicCtx, index: number): ByteField | undefined {
    const { symbols } = ctx;
    const ty = symbols.tyByIdx(index);
    if (ty.kind === 'AliasRef' && symbols.tyByIdx(symbols.aliasTargetOf(index).ty_idx).kind === 'cell') {
        const alias = symbols.getAlias(ty.alias_name);
        if (alias.custom_pack_unpack || alias.type_params?.length) return;
        if (ty.alias_name === 'SnakeData') return { kind: 'cell', size: null };
        const match = /^SnakeBytes(0|[1-9]\d*)$/.exec(ty.alias_name);
        if (match && Number.isSafeInteger(Number(match[1]))) return { kind: 'cell', size: Number(match[1]) };
        return;
    }
    const size = chainSize(ctx, index);
    if (size) return { kind: 'chunks', size };
}

export function abiByteChains(ctx: DynamicCtx, root: number) {
    const chains = new Map<string, ByteField>();
    if (ctx.symbols.tyByIdx(root).kind !== 'StructRef') return chains;
    for (const field of ctx.symbols.structFieldsOf(root, false)) {
        const spec = byteField(ctx, field.ty_idx);
        if (spec) chains.set(field.name, spec);
    }
    return chains;
}

function readCellBytes(cell: Cell, name: string, size: number | null) {
    const chunks: Buffer[] = [];
    let remaining = size;
    for (;;) {
        const part = cell.beginParse();
        const length = part.remainingBits / 8;
        if (!Number.isInteger(length) || part.remainingRefs > 1)
            throw new Error(`${name} must be a byte-aligned chain of cells`);
        if (remaining !== null) {
            if (length !== Math.min(127, remaining) || part.remainingRefs !== Number(remaining > 127))
                throw new Error(`${name} must contain ${size} bytes in chunks of up to 127 bytes`);
            remaining -= length;
        }
        chunks.push(part.loadBuffer(length));
        if (!part.remainingRefs) return Buffer.concat(chunks).toString('hex');
        cell = part.loadRef();
    }
}

type Chain = { ref: Slice | { $: 'Chunk'; data: Slice; next: Chain } };

function hex(chain: Chain): string {
    const chunks: Buffer[] = [];
    while (!(chain.ref instanceof Slice)) {
        chunks.push(chain.ref.data.clone().loadBuffer(127));
        chain = chain.ref.next;
    }
    chunks.push(chain.ref.clone().loadBuffer(chain.ref.remainingBits / 8));
    return Buffer.concat(chunks).toString('hex');
}

export function encodeAbiChain(value: unknown, name: string, spec: ByteField): Chain | Cell {
    if (typeof value !== 'string' || value.length % 2 || /[^0-9a-f]/i.test(value))
        throw new Error(`${name} must contain pairs of hex digits`);
    if (spec.size !== null && value.length !== spec.size * 2)
        throw new Error(`${name} must contain ${spec.size} bytes in hex`);
    const bytes = Buffer.from(value, 'hex');
    const chunk = (start: number) => beginCell().storeBuffer(bytes.subarray(start, start + 127));
    let offset = Math.max(0, Math.floor((bytes.length - 1) / 127) * 127);
    if (spec.kind === 'cell') {
        let next = chunk(offset).endCell();
        while (offset > 0) {
            offset -= 127;
            next = chunk(offset).storeRef(next).endCell();
        }
        return next;
    }
    let next: Chain = { ref: chunk(offset).asSlice() };
    while (offset > 0) {
        offset -= 127;
        next = { ref: { $: 'Chunk', data: chunk(offset).asSlice(), next } };
    }
    return next;
}

export function decodeAbiChains(chains: Map<string, ByteField>, value: unknown) {
    if (!chains.size || !value || typeof value !== 'object') return value;
    const result: Record<string, unknown> = { ...value };
    for (const [name, spec] of chains)
        result[name] =
            spec.kind === 'cell' ? readCellBytes(result[name] as Cell, name, spec.size) : hex(result[name] as Chain);
    return result;
}
