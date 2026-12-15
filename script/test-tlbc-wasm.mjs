import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { runInNewContext } from 'node:vm';

const directory = resolve(process.argv[2] ?? 'public/tlbc');

async function compile(schema) {
    const diagnostics = [];
    return new Promise((resolve, reject) => {
        const Module = {
            noInitialRun: true,
            wasmBinary: readFileSync(join(directory, 'tlbc.wasm')),
            printErr: (line) => diagnostics.push(line),
            onAbort: reject,
            onRuntimeInitialized() {
                try {
                    Module.FS.writeFile('schema.tlb', schema);
                    const status = Module.callMain(['-o', 'schema-auto', '-n', 'schema::gen', '-z', 'schema.tlb']);
                    const files = Module.FS.readdir('.')
                        .filter((name) => name.startsWith('schema-auto.'))
                        .map((name) => Module.FS.readFile(name, { encoding: 'utf8' }))
                        .join('\n');
                    resolve({ status, files, diagnostics });
                } catch (error) {
                    reject(error);
                }
            },
        };
        runInNewContext(readFileSync(join(directory, 'tlbc.js'), 'utf8'), {
            Module,
            require: createRequire(import.meta.url),
            __dirname: directory,
            module: { exports: {} },
            process: { ...process, exitCode: 0 },
            performance,
            console,
            TextDecoder,
            TextEncoder,
            setTimeout,
            clearTimeout,
        });
    });
}

for (const schema of [
    '_ text:SnakeString = Message;',
    '_ text:^SnakeString = Message;',
    readFileSync(new URL('../src/share/tlb/share.tlb', import.meta.url), 'utf8'),
]) {
    assert.doesNotMatch(schema, /string#_ tail:Any = SnakeString/);
    const result = await compile(schema);
    assert.equal(result.status, 0, result.diagnostics.join('\n'));
    assert.match(result.files, /t_SnakeString/);
    assert.doesNotMatch(result.files, /struct SnakeString final/);
}
const metadata = JSON.parse(readFileSync(join(directory, 'source.json'), 'utf8'));
const experimental = metadata.profile === 'experimental';
for (const [type, symbol] of [
    ['SnakeData', 't_SnakeData'],
    ['(SnakeBytes 129)', 't_SnakeBytes_129'],
]) {
    const result = await compile(`_ data:^${type} = Message;`);
    assert.equal(result.status === 0, experimental, result.diagnostics.join('\n'));
    if (experimental) assert.ok(result.files.includes(symbol));
}
const invalid = await compile('_ value:MissingType = Broken;');
assert.notEqual(invalid.status, 0);
process.stdout.write(`tlbc WASM ${metadata.profile ?? 'upstream'} checks passed\n`);
