import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import type { Plugin } from 'vite';
import { lezer } from '@lezer/generator/rollup';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { visualizer } from 'rollup-plugin-visualizer';

import { socialPreviews } from './script/render-preview.mjs';
import projectPackage from './package.json' with { type: 'json' };

const require = createRequire(import.meta.url);
const runtimeVersion: string = JSON.parse(
    readFileSync(require.resolve('@ton-community/tlb-runtime/package.json'), 'utf8'),
).version;

const tolkVersion: string = JSON.parse(readFileSync(require.resolve('@ton/tolk-js/package.json'), 'utf8')).version;
const abiCodecVersion: string = JSON.parse(
    readFileSync(require.resolve('@ton/tolk-abi-to-typescript/package.json'), 'utf8'),
).version;

const tlbcVersion: string = JSON.parse(readFileSync(require.resolve('@ilyar/tlbc/package.json'), 'utf8')).version;
const tlbcSource = JSON.parse(readFileSync(require.resolve('@ilyar/tlbc/source.json'), 'utf8'));

const demoVersion: string = projectPackage.version;
const runtimeSource: string = projectPackage.devDependencies['@ton-community/tlb-runtime'];
const runtimeReleaseUrl = runtimeSource
    .slice(0, runtimeSource.lastIndexOf('/'))
    .replace('/releases/download/', '/releases/tag/');
const runtimeCommit = runtimeSource.match(/\/releases\/download\/[^/]*-([0-9a-f]{7,40})\//i)?.[1].slice(0, 7);
const runtimeBuildVersion = runtimeCommit ? `${runtimeVersion}+${runtimeCommit}` : runtimeVersion;
const commitHash = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim().slice(0, 7);
const playgroundVersion = `${demoVersion}+${commitHash}`;

const isDevelop = !process.argv.includes('production');

export default {
    base: isDevelop ? '/' : '/tlb/',
    plugins: [
        socialPreviews,
        {
            name: 'tlbc-page',
            enforce: 'post',
            configureServer(server) {
                server.middlewares.use((req, _res, next) => {
                    req.url = req.url?.replace(/^\/tlbc\/(?:index\.html)?(?=\?|$)/, '/src/page/tlbc.html');
                    next();
                });
            },
            generateBundle(_, bundle) {
                const page = bundle['src/page/tlbc.html'];
                if (page.type !== 'asset') throw new Error('Expected the tlbc HTML asset');
                this.emitFile({ type: 'asset', fileName: 'tlbc/index.html', source: page.source });
                delete bundle['src/page/tlbc.html'];
            },
        } satisfies Plugin,
        {
            name: 'application-versions',
            transformIndexHtml(html: string) {
                return html
                    .replaceAll('%PLAYGROUND_VERSION%', playgroundVersion)
                    .replaceAll('%RUNTIME_VERSION%', runtimeBuildVersion)
                    .replaceAll('%RUNTIME_RELEASE_URL%', runtimeReleaseUrl)
                    .replaceAll('%ABI_CODEC_VERSION%', abiCodecVersion)
                    .replaceAll('%TOLK_VERSION%', tolkVersion)
                    .replaceAll('%TLBC_VERSION%', tlbcVersion)
                    .replaceAll('%TLBC_PR_URL%', tlbcSource.pullRequest.url)
                    .replaceAll('%TLBC_PR_NUMBER%', String(tlbcSource.pullRequest.number))
                    .replaceAll('%TLBC_COMMIT_URL%', `${tlbcSource.repository}/commit/${tlbcSource.revision}`)
                    .replaceAll('%TLBC_REVISION%', tlbcSource.revision.slice(0, 7));
            },
        },
        lezer(),
        nodePolyfills({
            include: ['buffer'],
        }),
        visualizer({
            filename: 'stats.html',
            gzipSize: true,
            brotliSize: true,
        }),
    ],
    define: {
        global: 'globalThis',
        'import.meta.env.GENERATOR_RUNTIME': JSON.stringify(`@ton-community/tlb-runtime ${runtimeBuildVersion}`),
        'import.meta.env.GENERATOR_ABI': JSON.stringify(`@ton/tolk-abi-to-typescript ${abiCodecVersion}`),
        'import.meta.env.GENERATOR_TLBC': JSON.stringify(`tlbc ${tlbcVersion}`),
        'import.meta.env.GENERATOR_PLAYGROUND': JSON.stringify(`playground ${playgroundVersion}`),
    },
    resolve: {
        dedupe: ['@codemirror/view', '@codemirror/state', '@codemirror/language'],
        alias: {
            buffer: 'buffer',
        },
    },
    optimizeDeps: {
        include: [
            'buffer',
            '@ton/tolk-js',
            '@ton-community/tlb-runtime/type-export.js',
            '@ton-community/tlb-runtime/dist/type-graph',
            'highlight.js/lib/core',
            ...['go', 'json', 'kotlin', 'python', 'swift', 'typescript'].map(
                (lang) => 'highlight.js/lib/languages/' + lang,
            ),
        ],
    },
    build: {
        target: 'esnext',
        minify: 'oxc',
        rolldownOptions: {
            input: { main: 'index.html', tlbc: 'src/page/tlbc.html' },
            output: {
                // The TLB parser selects visit methods by AST constructor name.
                keepNames: true,
                codeSplitting: {
                    groups: [{ name: 'editor', test: /node_modules\/(?:@codemirror|@lezer)\// }],
                },
            },
        },
        chunkSizeWarningLimit: 1000,
    },
};
