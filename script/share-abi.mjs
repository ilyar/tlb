import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { runTolkCompiler } from '@ton/tolk-js';

const source = new URL('../src/share/tolk/share.tolk', import.meta.url);
const target = new URL('../src/share/tolk/share.abi.json', import.meta.url);
const result = await runTolkCompiler({
    entrypointFileName: fileURLToPath(source),
    fsReadCallback: (path) => readFileSync(path, 'utf8'),
});
if (result.status === 'error') throw new Error(result.message);
const abi = JSON.stringify(result.abiJson, null, 2) + '\n';
if (process.argv.includes('--check')) {
    if (readFileSync(target, 'utf8') !== abi) throw new Error('Share ABI is outdated: run bun run gen:share-abi');
} else {
    writeFileSync(target, abi);
}
