import { Buffer } from 'buffer';

import { compileTolk } from './compile-tolk';

// tolk-js needs Buffer to decode its embedded WASM in a worker
Object.assign(globalThis, { Buffer });
globalThis.onmessage = async ({ data: { id, source } }) => {
    try {
        globalThis.postMessage({ id, abi: await compileTolk(source) });
    } catch (error) {
        globalThis.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
};
