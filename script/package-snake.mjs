import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function snakePackage(output, upstream) {
    if (upstream.revision !== 'e05ed9eb8681d3b008b128d0feae8e2594df382d' || upstream.pullRequest.number !== 2593)
        throw new Error('The snake patches require TON PR 2593 at e05ed9e');
    const patches = ['001-snake-data.patch', '002-snake-bytes.patch'].map((name) => {
        const path = fileURLToPath(new URL('../patch/tlbc/' + name, import.meta.url));
        const sha256 = createHash('sha256').update(readFileSync(path)).digest('hex');
        mkdirSync(join(output, 'patch'), { recursive: true });
        copyFileSync(path, join(output, 'patch', name));
        return { name, sha256 };
    });
    const suffix = createHash('sha256').update(JSON.stringify(patches)).digest('hex').slice(0, 7);
    const version = `${upstream.baseRelease.version}-snake.2.pr.${upstream.pullRequest.number}.${upstream.revision.slice(0, 7)}.patches.${suffix}`;
    const source = { ...upstream, profile: 'experimental', patches };
    const readme = readFileSync(new URL('../patch/tlbc/README.md', import.meta.url), 'utf8').replaceAll(
        'https://github.com/ilyar/tlb/releases',
        `https://github.com/ilyar/tlb/releases/tag/tlbc-${version}`,
    );
    writeFileSync(join(output, 'README.md'), readme);
    const pkg = {
        name: '@ilyar/tlbc-wasm-snake',
        version,
        description: 'Generate C++ from TLB schemas with SnakeString, SnakeData and SnakeBytes',
        homepage: 'https://ilyar.github.io/tlb/tlbc/',
        readme,
        readmeFilename: 'README.md',
        license: 'GPL-2.0-or-later',
        main: 'tlbc.js',
        repository: 'https://github.com/ilyar/tlb.git',
        publishConfig: { registry: 'https://npm.pkg.github.com' },
    };
    for (const [file, value] of [
        ['source.json', source],
        ['package.json', pkg],
    ])
        writeFileSync(join(output, file), JSON.stringify(value, null, 2) + '\n');
    copyFileSync(new URL('./build-snake-wasm.sh', import.meta.url), join(output, 'build-tlbc-wasm.sh'));
    return version;
}
