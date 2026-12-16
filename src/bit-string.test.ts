import { BitString } from '@ton/core';

import { parseBits } from './bit-string';

test('round-trips TON hex at every cell bit length', () => {
    const bytes = Buffer.alloc(128, 0xa5);
    bytes[0] = 0;
    for (let length = 0; length <= 1023; length++) {
        const bits = new BitString(bytes, 0, length);
        expect(parseBits(bits.toString()).equals(bits)).toBe(true);
    }
});

test.each(['_', '0_', '10_', 'B__', 'GG', '0'.repeat(256), 'F'.repeat(257) + '_'])(
    'rejects malformed or oversized bit strings: %s',
    (hex) => expect(() => parseBits(hex)).toThrow(),
);
