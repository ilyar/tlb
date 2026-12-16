import { Address, beginCell, Cell } from '@ton/core';

import { parseBits } from '../bit-string';
import { byteChainCells } from '../byte-chain';

function formattedField(name: string, title: string, formats: string[], control: 'textarea' | 'input') {
    const field = document.createElement('div');
    field.className = 'formatted-field';
    const header = document.createElement('div');
    const label = document.createElement('span');
    label.textContent = `${name}: ${title}`;
    const format = document.createElement('select');
    format.setAttribute('aria-label', name + ' format');
    for (const option of formats) format.add(new Option(option, option.toLowerCase()));
    header.append(label, format);

    const input = document.createElement(control);
    input.setAttribute('aria-label', name);
    input.spellcheck = false;
    input.autocapitalize = 'off';
    field.append(header, input);
    return { field, format, input };
}

export function addressField(name: string, value: string, raw: boolean, edit: (value: string) => void) {
    const { field, format, input } = formattedField(name, 'address', ['Friendly', 'Raw'], 'input');
    let address: Address | undefined;
    function read(text: string) {
        try {
            address = Address.parse(text);
        } catch {
            address = undefined;
        }
        format.disabled = !address && !!text;
        input.setCustomValidity(address ? '' : 'Enter a TON address');
    }
    function display() {
        if (address) input.value = format.value === 'raw' ? address.toRawString() : address.toString();
    }
    input.value = value;
    read(value);
    display();
    format.onchange = display;
    input.oninput = () => {
        read(input.value.trim());
        edit(address ? (raw ? address.toRawString() : address.toString()) : input.value);
    };
    input.onblur = display;
    return field;
}

export function bitsField(name: string, width: number, value: string, slice: boolean, edit: (value: string) => void) {
    const row = document.createElement('label');
    row.textContent = `${name}: bits${width} · Hex`;
    const input = document.createElement(width > 256 ? 'textarea' : 'input');
    input.setAttribute('aria-label', name);
    input.spellcheck = false;
    const digits = Math.ceil(width / 4);
    input.value = value.replace(/^hex:/, '');
    if (value && !value.startsWith('hex:')) {
        try {
            const bits = slice ? Cell.fromBase64(value).bits : parseBits(value);
            if (bits.length === width && width > 0) {
                const cell = beginCell().storeBits(bits).endCell();
                input.value = cell.beginParse().loadUintBig(width).toString(16).padStart(digits, '0').toUpperCase();
            }
        } catch {
            // Keep the draft editable after switching back from JSON
        }
    }
    function read() {
        const hex = input.value.trim();
        try {
            if (hex.length !== digits || /[^0-9a-f]/i.test(hex)) throw new Error();
            const cell = beginCell()
                .storeUint(hex ? BigInt('0x' + hex) : 0n, width)
                .endCell();
            input.setCustomValidity('');
            return slice ? cell.toBoc().toString('base64') : cell.bits.toString();
        } catch {
            input.setCustomValidity(`Enter ${width} bits in hex`);
            return 'hex:' + hex;
        }
    }
    read();
    input.oninput = () => edit(read());
    row.append(input);
    return row;
}

export function byteField(
    name: string,
    title: string,
    size: number | null,
    value: string,
    edit: (hex: string) => void,
) {
    const { field, format, input } = formattedField(name, title, ['Hex', 'Base64'], 'textarea');
    const status = document.createElement('small');
    field.append(status);

    // Preserve incomplete Base64 input when switching tabs
    if (value.startsWith('base64:')) {
        format.value = 'base64';
        input.value = value.slice(7);
    } else input.value = value;

    function read() {
        const text = input.value.replace(/\s/g, '');
        const base64 = format.value === 'base64';
        const bytes = Buffer.from(text, base64 ? 'base64' : 'hex');
        const valid = base64
            ? [bytes.toString('base64'), bytes.toString('base64').replace(/=+$/, '')].includes(text)
            : bytes.length * 2 === text.length && !/[^a-f\d]/i.test(text);
        const count = byteChainCells(bytes.length);
        const matches = size === null || bytes.length === size;
        const length = matches ? String(bytes.length) : `${bytes.length} of ${size}`;
        status.textContent = valid
            ? `${length} bytes · ${count} ${count === 1 ? 'cell' : 'cells'}`
            : base64
              ? 'Invalid Base64'
              : 'Enter pairs of hex digits';
        input.setCustomValidity(valid && matches ? '' : status.textContent);
        format.disabled = !valid;
        return valid ? bytes.toString('hex') : base64 ? 'base64:' + text : text;
    }

    let hex = read();
    input.oninput = () => {
        hex = read();
        edit(hex);
    };
    format.onchange = () => {
        input.value = format.value === 'hex' ? hex : Buffer.from(hex, 'hex').toString('base64');
    };
    return field;
}

export function integerField(
    name: string,
    title: string,
    bits: number | undefined,
    value: string,
    edit: (decimal: string) => void,
) {
    const { field, format, input } = formattedField(name, title, ['Decimal', 'Hex'], 'input');
    if (bits === 256) field.classList.add('integer-256');
    const digits = bits ? Math.ceil(bits / 4) : 1;
    const validDecimal = /^-?\d+$/;
    const draft = /^(hex|decimal):(.*)$/.exec(value);
    let decimal = value;
    if (draft) format.value = draft[1];
    else if (name === 'hash' && validDecimal.test(value)) format.value = 'hex';

    function display() {
        const hex = format.value === 'hex';
        field.classList.toggle('decimal', !hex);
        input.inputMode = hex ? 'text' : 'numeric';
        if (!hex || !decimal) {
            input.value = decimal;
            return;
        }
        const n = BigInt(decimal);
        input.value = (n < 0n ? '-' : '') + (n < 0n ? -n : n).toString(16).padStart(digits, '0');
    }

    function read() {
        const text = input.value.trim();
        const hex = format.value === 'hex';
        const valid = (hex ? /^-?[0-9a-f]+$/i : validDecimal).test(text);
        input.setCustomValidity(valid ? '' : hex ? 'Enter hex digits' : 'Enter a decimal integer');
        format.disabled = !valid && text !== '';
        // The runtime accepts an empty string as zero and infers the base from prefixes
        if (!valid) return format.value + ':' + text;
        if (!hex) return BigInt(text).toString();
        const magnitude = BigInt('0x' + text.replace(/^-/, ''));
        return (text.startsWith('-') ? -magnitude : magnitude).toString();
    }

    if (draft) input.value = draft[2];
    else display();
    decimal = read();
    input.oninput = () => {
        decimal = read();
        edit(decimal);
    };
    input.onblur = () => {
        if (input.validity.valid) display();
    };
    format.onchange = () => {
        if (!input.value.trim()) {
            decimal = '';
            edit(read());
        }
        display();
    };
    return field;
}
