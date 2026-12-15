import { beginCell, Cell } from '@ton/core';

import { decodeShareCell, encodeShareCell } from './share';
import type { Payload, Share } from './share.d';
import { decodeShareCell as decodeTlb, encodeShareCell as encodeTlb } from '../tlb/share';
import type { Share as TlbShare } from '../tlb/share.d';

// Only the JS discriminator differs; the Share wire layout must stay identical.
function tlbValue(value: unknown): unknown {
    if (value instanceof Cell || !value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key === '$' ? 'kind' : key, tlbValue(item)]));
}

const payloads: Payload[] = [
    { $: 'Payload_none' },
    { $: 'Payload_boc', value: { $: 'Boc_cell', data: beginCell().storeUint(42, 8).storeRef(Cell.EMPTY).endCell() } },
    { $: 'Payload_boc', value: { $: 'Boc_hex', data: 'unfinished BoC' } },
    { $: 'Payload_data', value: { $: 'Data', data: '{"kind":"Example","value":"9007199254740993"}' } },
];

for (const schemaKind of ['Schema_tlb', 'Schema_abi', 'Schema_tolk'] as const) {
    for (const schema of ['', '_ value:uint64 = Example;', 'Схема '.repeat(400)]) {
        test.each(payloads)(
            `${schemaKind} encodes payload %# with the same Share layout (schema length ${schema.length})`,
            (payload) => {
                const value: Share = { $: 'Share', schema: { $: schemaKind, data: schema }, payload };
                const tlb = tlbValue(value) as TlbShare;
                const cell = encodeTlb(tlb);
                expect(encodeShareCell(value).hash()).toEqual(cell.hash());
                expect(encodeShareCell(decodeShareCell(cell)).hash()).toEqual(cell.hash());
                expect(decodeTlb(encodeShareCell(value))).toEqual(tlb);
                expect(encodeTlb(decodeTlb(cell)).hash()).toEqual(cell.hash());
            },
        );
    }
}

test.each([decodeTlb, decodeShareCell])(
    'codec %# rejects unknown versions and trailing root bits or references',
    (decode) => {
        const value: Share = { $: 'Share', schema: { $: 'Schema_tlb', data: '' }, payload: { $: 'Payload_none' } };
        const cell = encodeShareCell(value);
        expect(() => decode(beginCell().storeUint(2, 8).storeSlice(cell.beginParse().skip(8)).endCell())).toThrow();
        expect(() => decode(beginCell().storeSlice(cell.beginParse()).storeBit(0).endCell())).toThrow();
        expect(() => decode(beginCell().storeSlice(cell.beginParse()).storeRef(Cell.EMPTY).endCell())).toThrow();
    },
);
