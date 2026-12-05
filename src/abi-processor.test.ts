import { Address, beginCell, Cell } from '@ton/core';

import { AbiProcessor } from './abi-processor';
import aliasAddress from './fixtures/alias-address.abi.json';
import samples from '../data/samples.json';

function counter() {
    return JSON.parse(JSON.stringify(samples.find((s) => s.id === 'tolk-abi-counter')!.schema));
}
function roundtrip(processor: AbiProcessor, cell: Cell) {
    const decoded = processor.updateBoc(cell.toBoc().toString('base64'));
    if (!decoded.success) throw decoded.error;
    const data = processor.state.data;
    const ctx = processor.ctx;
    const encoded = processor.updateData(data);
    if (!encoded.success) throw encoded.error;
    expect(Cell.fromBase64(encoded.value.boc).hash()).toEqual(cell.hash());
    expect(processor.ctx).toBe(ctx);
    return JSON.parse(data);
}

test('bounds failed union hydration and resets the work limit for the next edit', () => {
    const abi = counter();
    let childType = 13;
    let invalid: unknown = 'not an integer';
    let valid: unknown = '7';
    for (let level = 0; level < 20; level++) {
        const variants = ['A', 'B'].map((prefix, tag) => {
            const name = `${prefix}${level}`;
            const index = abi.unique_types.length;
            abi.unique_types.push({ kind: 'StructRef', struct_name: name });
            abi.declarations.push({
                kind: 'struct',
                name,
                ty_idx: index,
                fields: [{ name: 'child', ty_idx: childType }],
            });
            return { variant_ty_idx: index, prefix_num: tag, prefix_len: 1, stack_type_id: index, stack_width: 1 };
        });
        childType = abi.unique_types.length;
        abi.unique_types.push({ kind: 'union', variants, stack_width: 2 });
        invalid = { $: `A${level}`, child: invalid };
        valid = { $: `A${level}`, child: valid };
    }
    abi.declarations[0].fields[0].ty_idx = childType;
    const processor = new AbiProcessor(JSON.stringify(abi));
    const input = JSON.stringify({ $: 'Counter', value: valid });
    expect(processor.updateData(input).success).toBe(true);
    const before = processor.state.boc;
    const lookup = jest.spyOn(processor.ctx.symbols, 'tyByIdx');
    try {
        // Also fail deterministically if the work limit ever stops propagating through unions.
        const original = lookup.getMockImplementation()!;
        lookup.mockImplementation((...args) => {
            if (lookup.mock.calls.length > 50000) throw new Error('Unbounded type lookup');
            return original.apply(processor.ctx.symbols, args);
        });
        const result = processor.updateData(JSON.stringify({ $: 'Counter', value: invalid }));
        expect(result.success).toBe(false);
        if (!result.success) expect(result.error.message).toBe('ABI value conversion exceeds 10000 steps');
        expect(lookup.mock.calls.length).toBeLessThan(50000);
        expect(processor.state.boc).toBe(before);
    } finally {
        lookup.mockRestore();
    }
    expect(processor.updateData(input).success).toBe(true);
    expect(processor.state.boc).toBe(before);
});

test('preserves uint64 decimal strings, the $ discriminator and a physical kind field', async () => {
    const abi = counter();
    abi.unique_types[13].n = 64;
    abi.declarations[0].fields.push({ name: 'kind', ty_idx: 13 });
    const processor = new AbiProcessor(JSON.stringify(abi));
    const cell = beginCell().storeUint(18446744073709551615n, 64).storeUint(9007199254740993n, 64).endCell();
    expect(roundtrip(processor, cell)).toEqual({
        $: 'Counter',
        value: '18446744073709551615',
        kind: '9007199254740993',
    });
    const before = processor.state;
    await expect(processor.toTLB()).rejects.toThrow(/kind/);
    expect(processor.state).toEqual(before);
    expect(processor.source).toBe(JSON.stringify(abi));
    expect(processor.updateData('{"$":"Counter","value":9007199254740993,"kind":"1"}').success).toBe(false);
});

// Tolk 1.5.0 fixture: https://github.com/ilyar/tlb-runtime/blob/77f0411/testdata/tolk/AliasAddress.tolk
for (const owner of [null, new Address(0, Buffer.alloc(32, 7))]) {
    test(`preserves AliasAddress bytes 11 07 with ${owner ? 'present' : 'empty'} owner`, () => {
        const processor = new AbiProcessor(JSON.stringify(aliasAddress));
        const cell = beginCell().storeUint(0x1107, 16).storeAddress(owner).endCell();
        const data = roundtrip(processor, cell);
        expect(data.choice).toEqual({ $: 'A', x: '7' });
        expect(data.owner).toBe(owner?.toRawString() ?? null);
        expect(Cell.fromBase64(processor.state.boc).beginParse().loadUint(16)).toBe(0x1107);
    });
}

test('rejects remaining root bits and references on the slice used by the decoder', () => {
    const processor = new AbiProcessor(JSON.stringify(counter()));
    for (const cell of [
        beginCell().storeUint(42, 16).endCell(),
        beginCell().storeUint(42, 8).storeRef(Cell.EMPTY).endCell(),
    ]) {
        const result = processor.updateBoc(cell.toBoc().toString('base64'));
        expect(result.success).toBe(false);
        if (!result.success) expect(result.error.message).toMatch(/not empty/i);
    }
});

test('retains the selected ABI root when editing Data and reading the next cell', () => {
    const abi = counter();
    abi.unique_types.push({ kind: 'StructRef', struct_name: 'Other' });
    abi.declarations.push({ kind: 'struct', name: 'Other', ty_idx: 14, fields: [{ name: 'other', ty_idx: 13 }] });
    abi.incoming_messages.push({ body_ty_idx: 14 });
    const processor = new AbiProcessor(JSON.stringify(abi));
    roundtrip(processor, beginCell().storeUint(42, 8).endCell());
    expect(processor.choices.map((c) => c.label)).toEqual(['Other', 'Counter']);
    processor.selectChoice(1);
    expect(processor.updateData('{"$":"Counter","value":"43"}').success).toBe(true);
    expect(processor.updateBoc(processor.state.boc).success).toBe(true);
    expect(processor.choices[processor.defaultChoice].label).toBe('Counter');
    processor.selectChoice(0);
    expect(JSON.parse(processor.state.data)).toEqual({ $: 'Other', other: '43' });
    processor.updateBoc('');
    expect(processor.choices.map((choice) => choice.label)).toEqual(['Other', 'Counter']);
    processor.selectChoice(1);
    expect(processor.updateData('{"$":"Counter","value":"44"}').success).toBe(true);
});

test('round-trips an ABI and exports TL-B when an unsupported enum is unused', async () => {
    const abi = counter();
    abi.unique_types.push({ kind: 'EnumRef', enum_name: 'Wide' });
    abi.declarations.push({
        kind: 'enum',
        name: 'Wide',
        ty_idx: 14,
        encoded_as_ty_idx: 11,
        members: [{ name: 'large', value: '9007199254740993' }],
    });
    const processor = new AbiProcessor(JSON.stringify(abi));
    const cell = beginCell().storeUint(42, 8).endCell();
    expect(roundtrip(processor, cell)).toEqual({ $: 'Counter', value: '42' });
    await expect(processor.toTLB()).resolves.toBe('_#_ value:uint8 = Counter;');
    expect(roundtrip(processor, cell)).toEqual({ $: 'Counter', value: '42' });
});
