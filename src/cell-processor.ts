import { BitString, Cell, Dictionary, ExternalAddress } from '@ton/core';
import { Result, runtimeBy, replacer, blockSchema } from '@ton-community/tlb-runtime';

import { byteChainFields, mapByteChains } from './byte-chain';
import { parseBits } from './bit-string';
import { readBocRoots } from './boc';
import type { CellData } from './processor-types';
import { DecodeChoice, decodeChoices, withArguments } from './decode-choices';

export const defaultSchema = 'message#_ len:(## 7) { len <= 127 } text:(bits (len * 8)) = Message;';

export const defaultBoc = 'te6cckEBAQEAFwAAKSioyuboQNrK5ubCzspA0txAxsrY2Whv0fw=';

function displayValue(key: string, value: unknown): unknown {
    if (value instanceof Cell) return { $cell: value.toBoc().toString('base64') };
    if (value instanceof BitString) return { $bits: value.toString() };
    if (value instanceof ExternalAddress) return { $external: [value.bits, value.value.toString()] };
    if (value instanceof Dictionary) return Object.fromEntries(value);
    return replacer(key, value);
}

function readValue(_key: string, value: unknown): unknown {
    if (!value || typeof value !== 'object' || Object.keys(value).length !== 1) return value;
    if ('$cell' in value && typeof value.$cell === 'string') return Cell.fromBase64(value.$cell);
    if ('$bits' in value && typeof value.$bits === 'string') {
        return parseBits(value.$bits);
    }
    if ('$external' in value && Array.isArray(value.$external)) {
        const [bits, address] = value.$external;
        return new ExternalAddress(BigInt(address), bits);
    }
    return value;
}

export class CellProcessor {
    private boc: string = '';
    choices: DecodeChoice[] = [];
    defaultChoice = -1;
    private cell?: Cell;
    private data: string = '{}';
    readonly runtime;
    private readonly byteChains;

    constructor(schema: string) {
        if (!schema.trim()) throw new Error('Schema cannot be empty');
        this.runtime = runtimeBy(schema.replace('block.tlb', blockSchema));
        this.byteChains = byteChainFields(this.runtime);
    }

    get state(): CellData {
        return { schema: this.runtime.schema, boc: this.boc, data: this.data };
    }

    public selectChoice(index: number, args: number[] = []): Result<CellData> {
        const choice = this.choices[index];
        try {
            if (!choice || !this.cell) throw new Error('Select a matching type');
            const value = choice.value ?? withArguments(this.runtime, this.cell, choice, args);
            let compacted = false;
            const text = JSON.stringify(
                value,
                (key, item) => {
                    const mapped = mapByteChains(this.byteChains, item, 'decode');
                    if (mapped !== item) compacted = true;
                    return displayValue(key, mapped);
                },
                2,
            );
            // Check the round trip because exact decoding only checks the root
            if (compacted && !this.runtime.encodeCell(this.parseData(text)).equals(this.cell))
                throw new Error('ByteChain conversion would change the original cell');
            this.data = text;
            return { success: true, value: this.state };
        } catch (error) {
            return { success: false, error: error instanceof Error ? error : new Error('Invalid arguments') };
        }
    }

    public updateBoc(newBoc: string): Result<CellData> {
        this.choices = [];
        this.defaultChoice = -1;
        this.cell = undefined;
        if (!newBoc || newBoc.trim() === '') {
            this.boc = '';
            this.data = '{}';
            return { success: true, value: this.state };
        }

        this.boc = newBoc;
        try {
            const roots = readBocRoots(this.boc);
            if (roots.length !== 1) throw new Error('Decoding requires a single root cell');
            this.cell = roots[0];
            this.choices = decodeChoices(this.runtime, this.cell);
            if (!this.choices.length) throw new Error('No type in the schema matches the complete cell');
            this.defaultChoice = this.choices.findIndex((choice) => choice.root === this.runtime.lastTypeName);
            if (this.defaultChoice < 0) this.defaultChoice = this.choices.length - 1;
            if (this.choices[this.defaultChoice].value) return this.selectChoice(this.defaultChoice);
            this.data = '';
        } catch (error) {
            return {
                success: false,
                error: new Error(`Parse ${error instanceof Error ? error.message : 'unknown error'}`),
            };
        }
        return { success: true, value: this.state };
    }

    private parseData(text: string) {
        return JSON.parse(text, (key, item) => mapByteChains(this.byteChains, readValue(key, item), 'encode'));
    }

    public updateData(newData: string): Result<CellData> {
        this.choices = [];
        this.defaultChoice = -1;
        this.data = newData.trim();
        try {
            const data = this.parseData(this.data);
            if (!data || typeof data.kind !== 'string' || !data.kind)
                throw new Error('Data must include a kind from the schema');
            this.boc = this.runtime.encodeCell(data).toBoc().toString('base64');
        } catch (error) {
            return {
                success: false,
                error: new Error(`Encode ${error instanceof Error ? error.message : 'unknown error'}`),
            };
        }
        return { success: true, value: this.state };
    }
}
