import { beginCell } from '@ton/core';

export function parseBits(hex: string) {
    if (!/^(?:[0-9a-f]+_?)?$/i.test(hex)) throw new Error('Invalid hexadecimal bit string');
    const digits = hex.replace(/_$/, '');
    let length = digits.length * 4;
    let n = digits ? BigInt('0x' + digits) : 0n;
    if (hex.endsWith('_')) {
        if (!n || !(n & 15n)) throw new Error('Invalid bit string terminator');
        while (!(n & 1n)) {
            n >>= 1n;
            length--;
        }
        n >>= 1n;
        length--;
    }
    return beginCell().storeUint(n, length).endCell().bits;
}
