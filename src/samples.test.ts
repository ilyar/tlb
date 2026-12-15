import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect } from '@jest/globals';
import { Address, Cell, Dictionary } from '@ton/core';
import Ajv2020 from 'ajv/dist/2020';

import { compileTolk } from './compile-tolk';
import { AbiProcessor } from './abi-processor';
import { readBocRoots } from './boc';
import catalogSchema from '../data/schema.json';
import samples from '../data/samples.json';
import { CellProcessor } from './cell-processor';

describe('documentation samples', () => {
    it('matches the published sample catalog schema', () => {
        const validate = new Ajv2020().compile(catalogSchema);
        expect(validate(samples) ? [] : validate.errors).toEqual([]);
        expect(validate([{ title: 'Incomplete', boc: '00', schema: {} }])).toBe(false);
    });

    it('accepts documentation per format and rejects incomplete or unknown entries', () => {
        const validate = new Ajv2020().compile(catalogSchema);
        const sample = { title: 'Example', schema: '_ value:uint8 = Example;', boc: '00' };
        for (const documentation of [
            'https://example.com/docs',
            { tlb: { url: 'https://example.com/tlb' } },
            { tolk: { url: 'https://example.com/tolk', title: 'Tolk implementation' } },
        ])
            expect(validate([{ ...sample, documentation }])).toBe(true);
        for (const documentation of [{}, { tlb: {} }, { tlb: { url: '' } }, { abi: { url: 'https://example.com' } }])
            expect(validate([{ ...sample, documentation }])).toBe(false);
    });

    it('compiles paired Tolk sources and preserves each sample hash', async () => {
        for (const sample of samples) {
            if (!sample.tolk) continue;
            const path = sample.tolk === 'share' ? 'share/tolk/share.tolk' : '../data/' + sample.tolk + '.tolk';
            const processor = new AbiProcessor(await compileTolk(readFileSync(join(__dirname, path), 'utf8')));
            expect(processor.updateBoc(sample.boc).success).toBe(true);
            expect(processor.updateData(processor.state.data).success).toBe(true);
            expect(readBocRoots(processor.state.boc)[0].hash()).toEqual(readBocRoots(sample.boc)[0].hash());
        }
    });

    // TON cells can be independently allocated while representing the same bits and references.
    expect.addEqualityTesters([
        (left, right) => (left instanceof Cell && right instanceof Cell ? left.equals(right) : undefined),
        function (left, right) {
            if (left instanceof Dictionary && right instanceof Dictionary)
                return this.equals(new Map(left), new Map(right));
            return undefined;
        },
        (left, right) => (left instanceof Address && right instanceof Address ? left.equals(right) : undefined),
    ]);

    it('preserves the ML-DSA-44 vector and its canonical byte chains from TON PR 2671', () => {
        const sample = samples.find(({ id }) => id === 'mldsa44')!;
        const root = Cell.fromBase64(sample.boc);
        expect(root.hash().toString('hex')).toBe('a543d17562c097e44970665cbea848494f3b7358b6f0febe546f1dca011138d0');
        const input = root.beginParse();
        expect(input.loadBuffer(32)).toEqual(Buffer.from(Array.from({ length: 32 }, (_, i) => i)));

        // Runtime exact mode checks the root only. TVM consumes every referenced cell exactly.
        for (const size of [2420, 1312]) {
            let chunk = input.loadRef().beginParse();
            let remaining = size;
            while (remaining > 127) {
                remaining -= 127;
                chunk.loadBuffer(127);
                const next = chunk.loadRef();
                chunk.endParse();
                chunk = next.beginParse();
            }
            chunk.loadBuffer(remaining);
            chunk.endParse();
        }
        input.endParse();
    });

    it.each(samples)('$title decodes and encodes its prepared cell', (sample) => {
        const processor =
            typeof sample.schema === 'string'
                ? CellProcessor.from(sample.schema)
                : new AbiProcessor(JSON.stringify(sample.schema));
        const result = processor.updateBoc(sample.boc);
        if (!result.success) throw result.error;
        if (sample.kind) {
            const index = processor.choices.findIndex(
                ({ value }) =>
                    value &&
                    typeof value === 'object' &&
                    ('kind' in value ? value.kind : '$' in value ? value.$ : undefined) === sample.kind,
            );
            expect(index).toBeGreaterThanOrEqual(0);
            expect(processor.selectChoice(index).success).toBe(true);
        }
        const encoded = processor.updateData(processor.state.data);
        if (!encoded.success) throw encoded.error;
        // The parsing fixture uses a longer label for the same dictionary.
        const canonical =
            sample.title === 'Hashmap parsing example'
                ? samples.find(({ title }) => title === 'Hashmap')!.boc
                : sample.boc;
        expect(readBocRoots(processor.state.boc)[0].equals(readBocRoots(canonical)[0])).toBe(true);
    });
});
