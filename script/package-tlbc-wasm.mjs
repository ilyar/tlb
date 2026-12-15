import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { snakePackage } from './package-snake.mjs';

const [source, output, pullRequest, profile = 'upstream'] = process.argv.slice(2);
if (!['upstream', 'experimental'].includes(profile) || !source || !output || !/^[1-9]\d*$/.test(pullRequest ?? '')) {
    throw new Error('Usage: package-tlbc-wasm.mjs <TON source> <output> <PR number> [upstream|experimental]');
}
const git = (...args) => execFileSync('git', args, { cwd: source, encoding: 'utf8' }).trim();
const revision = git('rev-parse', 'HEAD');
const baseTag = git('tag', '--merged', revision, '--sort=-version:refname')
    .split('\n')
    .find((tag) => /^v\d+\.\d+(?:[.-]\d+)?$/.test(tag));
if (!baseTag) throw new Error('No TON release tag in source history, fetch the full history and tags');
const parts = baseTag.slice(1).split(/[.-]/).map(Number);
const baseVersion = [...parts, ...Array(3 - parts.length).fill(0)].join('.');
let version = `${baseVersion}+pr.${pullRequest}.${revision.slice(0, 7)}`;
const repository = 'https://github.com/ton-blockchain/ton';
mkdirSync(output, { recursive: true });
const write = (name, value) => writeFileSync(join(output, name), JSON.stringify(value, null, 2) + '\n');
const metadata = {
    repository,
    revision,
    emscripten: '4.0.17',
    baseRelease: { tag: baseTag, version: baseVersion, url: `${repository}/releases/tag/${baseTag}` },
    pullRequest: { number: Number(pullRequest), url: `${repository}/pull/${pullRequest}` },
};
write('source.json', metadata);
write('package.json', {
    name: '@ilyar/tlbc-wasm',
    version,
    description: 'Generate C++ from TLB schemas with the WebAssembly build of tlbc',
    license: 'GPL-2.0-or-later',
    main: 'tlbc.js',
});
if (profile === 'experimental') {
    version = snakePackage(output, metadata);
    for (const patch of ['001-snake-data.patch', '002-snake-bytes.patch'])
        execFileSync('git', ['apply', resolve(output, 'patch', patch)], { cwd: source });
}
if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `revision=${revision}\nversion=${version}\ntag=tlbc-${version}\n`);
}
process.stdout.write(`${version}\n`);
