import Ajv from 'ajv';
import { beginCell, Cell } from '@ton/core';
import { runtimeBy } from '@ton-community/tlb-runtime';

import samples from '../data/samples.json';
import { tlbFormSchema } from './editor/form-schema';
import { exportTypes } from './type-export';

function example(id: string) {
    const sample = samples.find((entry) => entry.id === id)!;
    return { cell: Cell.fromBase64(sample.boc), schema: sample.schema as string };
}

test.each([
    ['snake-string', 'snake-data', 'snake-bytes', 'snake-chain'],
    ['mldsa44', 'mldsa44-data', 'mldsa44-chain'],
])('matches the reference cell for %s', (...ids) => {
    const original = example(ids[0]).cell;
    for (const id of ids) {
        const { cell, schema } = example(id);
        const runtime = runtimeBy(schema);
        expect(cell.equals(original)).toBe(true);
        expect(runtime.encodeCell(runtime.decodeCell(cell, { exact: true })).equals(original)).toBe(true);
    }
});

test('joins UTF-8 across a reference before decoding text', () => {
    const text = 'a'.repeat(126) + '\u20ac';
    const cell = beginCell().storeStringRefTail(text).endCell();
    expect(runtimeBy(example('snake-string').schema).decodeCell(cell).data).toBe(text);
});

test('reads the same ASCII bytes as text, hex or Uint8Array', () => {
    const { cell, schema } = example('snake-string');
    const text = 'a'.repeat(127) + 'bc';
    expect(runtimeBy(schema).decodeCell(cell).data).toBe(text);
    expect(cell.refs[0].bits.length).toBe(1016);
    expect(cell.refs[0].refs[0].bits.length).toBe(16);
    for (const id of ['snake-data', 'snake-bytes']) {
        const runtime = runtimeBy(example(id).schema);
        expect(runtime.decodeCell(cell).data).toBe(Buffer.from(text).toString('hex'));
        const binary = runtimeBy(example(id).schema, { snakeFormat: 'uint8array' });
        const value = binary.decodeCell(cell);
        expect(value.data).toEqual(new TextEncoder().encode(text));
        expect(runtime.encodeCell(value).equals(cell)).toBe(true);
        expect(() => runtimeBy(example(id).schema, { maxSnakeDepth: 1 }).decodeCell(cell)).toThrow();
    }
});

test('enforces byte alignment, one continuation and fixed chunk sizes', () => {
    const raw = runtimeBy(example('snake-data').schema);
    const fixed = runtimeBy(example('snake-bytes').schema);
    const wrap = (child: Cell) => beginCell().storeRef(child).endCell();
    for (const invalid of [beginCell().storeBit(0), beginCell().storeRef(Cell.EMPTY).storeRef(Cell.EMPTY)]) {
        expect(() => raw.decodeCell(wrap(invalid.endCell()), { exact: true })).toThrow();
    }
    const split = wrap(
        beginCell()
            .storeBuffer(Buffer.alloc(126))
            .storeRef(beginCell().storeBuffer(Buffer.alloc(3)))
            .endCell(),
    );
    expect(raw.decodeCell(split).data).toBe('00'.repeat(129));
    expect(() => fixed.decodeCell(split, { exact: true })).toThrow(/SnakeBytes/);
    expect(() => fixed.encodeCell({ kind: 'Message', data: 'aa' })).toThrow(/129/);
    expect(() => raw.encodeCell({ kind: 'Message', data: 'aaZ' })).toThrow();
    expect(() => runtimeBy('_ bytes:^SnakeBytes = Sample;')).toThrow();
    expect(() => runtimeBy('_ bytes:SnakeData n:uint8 = Sample;')).toThrow();
});

test('uses resolved binary annotations for fixed, variable and dependent form fields', () => {
    const runtime = runtimeBy('_ n:uint8 fixed:^(SnakeBytes 0) raw:^SnakeData sized:^(SnakeBytes (n + 1)) = Message;');
    const fields = tlbFormSchema(runtime, {}).definitions!.Message.properties!;
    expect(fields.fixed.byteLength).toBe(0);
    expect(fields.raw.byteLength).toBeNull();
    expect(fields.sized.byteLength).toBeNull();
    expect(fields.sized['x-tlb-snake']).toMatchObject({
        kind: 'SnakeBytes',
        placement: 'ref',
        length: { kind: 'TLBBinaryOp', operation: '+' },
    });
});

test.each(['SnakeData', 'SnakeBytes'])('keeps a user-defined %s as a constructor in the form', (name) => {
    const runtime = runtimeBy(`_ value:uint8 = ${name}; _ data:^${name} = Message;`);
    const field = tlbFormSchema(runtime, { rootType: 'Message' }).definitions!.Message.properties!.data;
    expect(field.byteLength).toBeUndefined();
    expect(field['x-tlb-snake']).toBeUndefined();
    const cell = beginCell().storeRef(beginCell().storeUint(42, 8)).endCell();
    expect(runtime.decodeCell(cell, { exact: true }).data).toEqual({ kind: name, value: 42 });
});

test('exports binary chains as hex strings in data models and cell references in Tolk', () => {
    const runtime = runtimeBy(example('mldsa44').schema);
    expect(exportTypes(runtime, 'python', {})).toContain('"signature": "str"');
    expect(exportTypes(runtime, 'tolk', {})).toContain('signature: cell');
});

test('validates exported binary fields with Ajv 8 in strict mode', () => {
    const schema = runtimeBy('_ data:^(SnakeBytes 1) = Message;').toJSONSchema();
    const ajv = new Ajv({ strict: true });
    for (const keyword of ['x-tlb-snake', 'x-tlb-type']) ajv.addKeyword({ keyword, valid: true });
    const validate = ajv.compile(schema);
    const { schema: source, cell } = example('mldsa44');
    const runtime = runtimeBy<{ kind: 'MlDsa44'; hash: bigint; signature: string; public_key: string }>(source);
    const message = runtime.decodeCell(cell, { exact: true });
    expect(ajv.compile(runtime.toJSONSchema())({ ...message, hash: String(message.hash) })).toBe(true);
    expect(validate({ kind: 'Message', data: 'FF' })).toBe(true);
    for (const data of ['ff\n', '00aa', 'f', 'zz']) expect(validate({ kind: 'Message', data })).toBe(false);
});

test.each([true, false])('identifies exotic fragments of an ML-DSA-44 signature with exact=%s', (exact) => {
    const library = beginCell().storeUint(2, 8).storeUint(0, 256).endCell({ exotic: true });
    const chain = beginCell().storeBuffer(Buffer.alloc(127)).storeRef(library).endCell();
    for (const id of ['mldsa44', 'mldsa44-data']) {
        const { schema, cell } = example(id);
        const runtime = runtimeBy(schema);
        for (const [index, fragment] of [library, chain].entries()) {
            const invalid = beginCell().storeBits(cell.bits).storeRef(fragment).storeRef(cell.refs[1]).endCell();
            expect(() => runtime.decodeCell(invalid, { exact })).toThrow(
                expect.objectContaining({
                    details: {
                        path: 'MlDsa44.signature',
                        type: id === 'mldsa44' ? 'SnakeBytes' : 'SnakeData',
                        reason: 'exotic_cell',
                        cellIndex: index + 1,
                    },
                }),
            );
        }
    }
});
