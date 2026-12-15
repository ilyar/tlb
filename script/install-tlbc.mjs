import { copyFile, mkdir, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const target = fileURLToPath(new URL('../public/tlbc/', import.meta.url));
const source = dirname(require.resolve('@ilyar/tlbc-wasm-snake/package.json'));
const version = require('@ilyar/tlbc-wasm-snake/package.json').version;

const expected = require('../package.json').devDependencies['@ilyar/tlbc-wasm-snake'];
if (version !== expected) throw new Error(`Expected tlbc ${expected}, found ${version}`);

const patches = ['001-snake-data.patch', '002-snake-bytes.patch'];
for (const name of patches) {
    const local = await readFile(new URL('../patch/tlbc/' + name, import.meta.url));
    const published = await readFile(join(source, 'patch', name));
    if (!local.equals(published)) throw new Error(`Publish tlbc with ${name} and update the pinned version`);
}
await mkdir(target, { recursive: true });
for (const name of ['tlbc.js', 'tlbc.wasm', 'LICENSE.LGPL', 'GPLv2', 'LGPLv2', 'source.json', 'build-tlbc-wasm.sh'])
    await copyFile(join(source, name), join(target, name));
for (const name of patches) await copyFile(join(source, 'patch', name), join(target, name));
await rm(join(target, '.installed.json'), { force: true });
