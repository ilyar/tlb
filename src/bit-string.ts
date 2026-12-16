import { BitReader, BitString } from '@ton/core';

export function parseBits(hex: string) {
    if (!/^(?:[0-9a-f]+_?)?$/i.test(hex)) throw new Error('Invalid hexadecimal bit string');
    const padded = hex.endsWith('_');
    const digits = padded ? hex.slice(0, -1) : hex;
    if (padded && digits.endsWith('0')) throw new Error('Invalid bit string terminator');
    if (digits.length > (padded ? 256 : 255)) throw new Error('Bit string exceeds 1023 bits');

    const bytes = Buffer.from(digits.length % 2 ? digits + '0' : digits, 'hex');
    if (!padded) return new BitString(bytes, 0, digits.length * 4);
    const bits = new BitString(bytes, 0, bytes.length * 8);
    return new BitReader(bits).loadPaddedBits(bits.length);
}
