import { beginCell, Cell } from '@ton/core';

import samples from '../data/samples.json';
import { byteChainCells, decodeByteChain, encodeByteChain } from './byte-chain';
import { CellProcessor } from './cell-processor';

const sample = samples.find(({ id }) => id === 'mldsa44-chain')!;
const layout = (sample.schema as string).split('\n\n')[0];

it.each([0, 1, 126, 127, 128, 254, 255, 2420])('round-trips %i bytes as hex and Uint8Array', (length) => {
    const bytes = Uint8Array.from({ length }, (_, i) => i % 256);
    const hex = Buffer.from(bytes).toString('hex');
    const chain = encodeByteChain(bytes);
    expect(decodeByteChain(chain)).toBe(hex);
    expect(decodeByteChain(encodeByteChain(hex.toUpperCase()), 'uint8array')).toEqual(bytes);
    const proc = CellProcessor.from(layout + `\n_ bytes:^(ByteChain ${length} ${byteChainCells(length)}) = Packet;`);
    const encoded = proc.updateData(JSON.stringify({ kind: 'Packet', bytes: hex }));
    if (!encoded.success) throw encoded.error;
    const root = Cell.fromBase64(proc.state.boc);
    expect(root.depth()).toBe(Math.max(1, Math.ceil(length / 127)));
    const decoded = proc.updateBoc(proc.state.boc);
    if (!decoded.success) throw decoded.error;
    expect(JSON.parse(proc.state.data)).toEqual({ kind: 'Packet', bytes: hex });
});

it('preserves leading zeros and printable bytes in hex', () => {
    const proc = CellProcessor.from(layout + '\n_ bytes:^(ByteChain 3 1) = Packet;');
    const root = beginCell()
        .storeRef(beginCell().storeBuffer(Buffer.from('abc')))
        .endCell();
    expect(proc.updateBoc(root.toBoc().toString('base64')).success).toBe(true);
    expect(JSON.parse(proc.state.data).bytes).toBe('616263');
    expect(proc.updateData('{"kind":"Packet","bytes":"0000ff"}').success).toBe(true);
    expect(Cell.fromBase64(proc.state.boc).refs[0].bits.toString()).toBe('0000FF');
});

it('rejects invalid hex and wrong lengths before encoding', () => {
    const proc = CellProcessor.from(sample.schema as string);
    expect(proc.updateBoc(sample.boc).success).toBe(true);
    const data = JSON.parse(proc.state.data);
    expect(data.signature).toHaveLength(4840);
    expect(data.public_key).toHaveLength(2624);
    for (const signature of [data.signature.slice(1), 'zz' + data.signature.slice(2), data.signature + '00'])
        expect(proc.updateData(JSON.stringify({ ...data, signature })).success).toBe(false);
});

it('keeps unrelated constructors named ByteChain intact', () => {
    const proc = CellProcessor.from('last$_ value:uint8 = ByteChain 1;\n_ bytes:^(ByteChain 1) = Packet;');
    const root = beginCell().storeRef(beginCell().storeUint(42, 8)).endCell();
    expect(proc.updateBoc(root.toBoc().toString('base64')).success).toBe(true);
    expect(JSON.parse(proc.state.data).bytes.value).toBe(42);
});

it('rejects hidden bits or references in the middle of a chain', () => {
    const proc = CellProcessor.from(sample.schema as string);
    const root = Cell.fromBase64(sample.boc);
    const [signature, key] = root.refs;
    const second = signature.refs[0];
    for (const extra of [beginCell().storeBit(0), beginCell().storeRef(Cell.EMPTY)]) {
        const modified = beginCell().storeSlice(second.beginParse()).storeBuilder(extra);
        const chain = beginCell().storeBits(signature.bits).storeRef(modified);
        const input = beginCell().storeBits(root.bits).storeRef(chain).storeRef(key).endCell();
        const result = proc.updateBoc(input.toBoc().toString('base64'));
        expect(result.success).toBe(false);
        if (!result.success) expect(result.error.message).toMatch(/ByteChain/);
    }
});

it('keeps hex fields in shared links with the original ByteChain schema', () => {
    const schema = `last$_ {n:#} { n <= 127 } data:(bits (n * 8)) = ByteChain n;
more$_ {n:#} { n > 0 } data:bits1016 next:^(ByteChain n) = ByteChain (n + 127);
_ hash:uint256 signature:^(ByteChain 2420) public_key:^(ByteChain 1312) = MlDsa44;`;
    const proc = CellProcessor.from(schema);
    expect(proc.updateBoc(sample.boc).success).toBe(true);
    expect(JSON.parse(proc.state.data).signature).toHaveLength(4840);
    expect(proc.updateData(proc.state.data).success).toBe(true);
    expect(Cell.fromBase64(proc.state.boc).equals(Cell.fromBase64(sample.boc))).toBe(true);
});
