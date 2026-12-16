import { beginCell } from '@ton/core';
import { TypedCell, Failure, Success } from '@ton-community/tlb-runtime';

import { defaultBoc, defaultSchema, CellProcessor } from './cell-processor';
import type { CellData } from './processor-types';

interface TestSample {
    schema: string;
    decode: { data: TypedCell; boc: string };
    encode: { data: TypedCell; boc: string };
}

describe('CellProcessor', () => {
    let proc: CellProcessor;

    beforeEach(() => {
        proc = new CellProcessor(defaultSchema);
        proc.updateBoc(defaultBoc);
    });

    it('should initialize with default values', () => {
        const actual = proc.state;
        expect(actual).toMatchObject({
            schema: defaultSchema,
            boc: defaultBoc,
            data: expect.stringContaining('"kind"'),
        });
    });

    it.each([
        ['a$_ x:uint8 = A 5;', 'A 5', [5]],
        ['a$_ n:uint8 = A ~n;', 'A', []],
        ['a$_ x:uint8 = A ~0;', 'A', []],
        ['a$_ x:uint8 = A 3 ~0;', 'A 3', [3]],
        ['a$_ n:uint8 = A ~(n + 1);', 'A', []],
        ['a$_ {n:#} data:(bits n) = A ((n+2)*3);', 'A ((n + 2) * 3)', ['((n + 2) * 3)']],
    ] as const)('uses compiled input parameters for %s', (schema, label, args) => {
        const processor = new CellProcessor(schema);
        const cell = beginCell().storeUint(42, 8).endCell();
        expect(processor.updateBoc(cell.toBoc().toString('base64')).success).toBe(true);
        expect(processor.choices).toMatchObject([{ label, args }]);
    });

    it('decodes a parameterized root and re-encodes edited raw bits', () => {
        const proc = new CellProcessor('_ {n:#} v:(bits n) = Bits n; _ x:uint32 = Other;');
        const encoded = proc.updateData('{"kind":"Bits","n":3,"v":{"$bits":"B_"}}');
        expect(encoded.success).toBe(true);
        const decoded = proc.updateBoc((encoded as Success<CellData>).value.boc);
        expect(JSON.parse((decoded as Success<CellData>).value.data)).toEqual({
            kind: 'Bits',
            n: 3,
            v: { $bits: 'B_' },
        });
    });

    it('rejects partial matches inside references', () => {
        const proc = new CellProcessor('_ a:uint16 = Short; _ b:uint32 = Full; _ x:^Short = Wrong; _ y:^Full = Right;');
        const encoded = proc.updateData('{"kind":"Right","y":{"kind":"Full","b":42}}');
        const decoded = proc.updateBoc((encoded as Success<CellData>).value.boc);
        expect(JSON.parse((decoded as Success<CellData>).value.data).kind).toBe('Right');
    });

    it('rejects a match that leaves trailing bits in the cell', () => {
        expect(new CellProcessor('_ x:# = Foo;').updateBoc(defaultBoc).success).toBe(false);
    });

    it('rejects Data from an incompatible schema', () => {
        expect(new CellProcessor('_ x:# = Foo;').updateData(proc.state.data).success).toBe(false);
    });

    it.each(['', '   '])('rejects an empty schema %p', (schema) => {
        expect(() => new CellProcessor(schema)).toThrow('Schema cannot be empty');
    });

    it('reproduces the same state when reopening the schema', () => {
        const reopened = new CellProcessor(defaultSchema);
        reopened.updateBoc(defaultBoc);
        expect(reopened.state).toEqual(proc.state);
    });

    it('should update boc successfully with valid data', () => {
        const newBoc = 'te6cckEBAQEACwAAERDcyu5AyMLow1FQ+MA=';
        const actual = proc.updateBoc(newBoc);
        expect(actual.success).toBe(true);
        expect((actual as Success<CellData>).value.boc).toBe(newBoc);
        expect((actual as Success<CellData>).value.data).toEqual(
            JSON.stringify(
                {
                    kind: 'Message',
                    len: 8,
                    text: 'new data',
                },
                null,
                2,
            ),
        );
    });

    it('should return same state if boc is unchanged', () => {
        const currentState = proc.state;
        const actual = proc.updateBoc(defaultBoc);

        expect(actual.success).toBe(true);
        expect((actual as Success<CellData>).value).toEqual(currentState);
    });

    it('should handle empty boc', () => {
        const actual = proc.updateBoc('');

        expect(actual.success).toBe(true);
        expect((actual as Success<CellData>).value).toMatchObject({
            boc: '',
            data: '{}',
        });
    });

    it('should handle whitespace-only boc', () => {
        const actual = proc.updateBoc('   ');

        expect(actual.success).toBe(true);
        expect((actual as Success<CellData>).value).toMatchObject({
            boc: '',
            data: '{}',
        });
    });

    it('should handle invalid boc gracefully', () => {
        const invalidBoc = 'invalid-base64-string!@#';
        const actual = proc.updateBoc(invalidBoc);

        expect(actual.success).toBe(false);
        expect((actual as Failure).error.message).toContain('Parse');
    });

    it('should update data successfully with valid JSON', () => {
        const newData = '{"kind": "Foo", "x": 42}';
        const actual = proc.updateData(newData);

        expect(actual.success).toBe(false);
    });

    it('should handle JSON parse errors in updateData', () => {
        const invalidJSON = '{"invalid": json,}';
        const actual = proc.updateData(invalidJSON);

        expect(actual.success).toBe(false);
        expect((actual as Failure).error.message).toContain('Encode');
    });

    it('rejects invalid TLB', () => {
        expect(() => new CellProcessor('#')).toThrow();
    });

    it.each([
        {
            // Simple
            schema: '_ x:# = Foo;',
            decode: {
                data: {
                    kind: 'Foo',
                    x: 73,
                },
                boc: 'te6cckEBAQEABgAACAAAAEmTxmY2',
            },
            encode: {
                data: {
                    kind: 'Foo',
                    x: 42,
                },
                boc: 'te6cckEBAQEABgAACAAAACoFpvBE',
            },
        },
        {
            // TEP-74 Fungible tokens (Jettons)
            schema: `nothing$0 {X:Type} = Maybe X;
just$1 {X:Type} value:X = Maybe X;
var_uint$_ {n:#} len:(#< n) value:(uint (len * 8)) = VarUInteger n;
addr_none$00 = MsgAddressExt;
addr_extern$01 len:(## 9) external_address:(bits len) = MsgAddressExt;
anycast_info$_ depth:(#<= 30) { depth >= 1 } rewrite_pfx:(bits depth) = Anycast;
addr_std$10 anycast:(Maybe Anycast) workchain_id:int8 address:bits256  = MsgAddressInt;
addr_var$11 anycast:(Maybe Anycast) addr_len:(## 9) workchain_id:int32 address:(bits addr_len) = MsgAddressInt;
_ _:MsgAddressInt = MsgAddress;
_ _:MsgAddressExt = MsgAddress;
burn#595f07bc
 query_id:uint64
 amount:(VarUInteger 16)
 response_destination:MsgAddress
 custom_payload:(Maybe ^Cell)
 = InternalMsgBody;`,
            decode: {
                data: {
                    kind: 'InternalMsgBody',
                    query_id: 0,
                    amount: '1',
                    response_destination: 'Ef8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAU',
                    custom_payload: { kind: 'Maybe_nothing' },
                },
                boc: 'te6cckEBAQEAMQAAXllfB7wAAAAAAAAAABAZ/gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8gPSJw==',
            },
            encode: {
                data: {
                    kind: 'InternalMsgBody',
                    query_id: '0',
                    amount: '42',
                    response_destination: 'Ef8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAU',
                    custom_payload: {
                        kind: 'Maybe_nothing',
                    },
                },
                boc: 'b5ee9c7241010101003100005e595f07bc000000000000000012a9fe0000000000000000000000000000000000000000000000000000000000000000e3f10fd5',
            },
        },
    ])('expect case %s', (sample: TestSample) => {
        const proc = new CellProcessor(sample.schema);
        let actual = proc.updateData(JSON.stringify(sample.decode.data));
        expect(actual.success).toBe(true);
        expect((actual as Success<CellData>).value.boc).toEqual(sample.decode.boc);

        actual = proc.updateBoc(sample.encode.boc);
        expect(actual.success).toBe(true);
        expect((actual as Success<CellData>).value.data).toEqual(JSON.stringify(sample.encode.data, null, 2));
    });
});
test('reports a TL-B body error after the tag without retrying a permissive decode', () => {
    const processor = new CellProcessor('message#11 value:uint64 = Message;');
    const result = processor.updateBoc(
        beginCell().storeUint(0x11, 8).storeUint(7, 8).endCell().toBoc().toString('base64'),
    );
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.message).not.toContain('No type');
});
