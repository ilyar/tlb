# TLB Runtime: local development

## Run

Use Node.js 24 and Bun 1.4.5, as configured in [package.json](package.json) and [CI](.github/workflows/build.yml)

Run from the repository root

```bash
export NODE_AUTH_TOKEN="$(gh auth token -h github.com)"
bun install --frozen-lockfile
bun run dev
```

Keep the terminal open and use the address next to `Local:`, usually [localhost](http://127.0.0.1:5173/)

Restart the server with `Ctrl+C` and `bun run dev` after upgrading Vite

## Check

`bun install` configures the Git pre-commit hook to run `bun qa` before each commit

Install Playwright browsers once

```bash
bun run test:e2e:install
```

Run the checks before submitting changes

```bash
bun run lint
bun run test --runInBand
bun run test:e2e
```

The [E2E configuration](playwright.config.ts) builds the app and tests it in Chromium, Firefox and WebKit

CI runs Chromium

Test a running dev server with Playwright

```bash
PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173/ bun run test:e2e:chromium
```

Use the actual dev server address if Vite selects another port

## Codecs

[CellProcessor](src/cell-processor.ts) handles TLB

[TolkDocument](src/tolk-compiler.ts) starts a [worker](src/tolk-worker.ts) when you first open Tolk source

The worker compiles one file with the bundled standard library

[AbiProcessor](src/abi-processor.ts) accepts the generated ABI or pasted ABI JSON and reuses `DynamicCtx` while you edit BoC or Data

Both codecs use [`Cell`](https://www.npmjs.com/package/@ton/core)

ABI decoding calls `endParse()` on the same slice to catch trailing bits and references

The JSON editor stores ABI integers as decimal strings and restores `bigint` values from `unique_types` before encoding

ABI to TLB conversion runs on demand and keeps the original document if conversion fails

The [Share example](src/share/README.md) implements the same schema with both codecs

[Share links](src/share/links.ts) always use the TLB runtime

The footer reads installed package versions at build time in [vite.config.ts](vite.config.ts)

## Samples and generated types

Add presets to [data/samples.json](data/samples.json) following [data/schema.json](data/schema.json)

Each preset requires `title`, `schema` and `boc`

Use a TLB string or a Tolk ABI 1.0 object for `schema`

Set `tolk` to a source key from [app.ts](src/app.ts) to pair a TLB sample with a Tolk file

Add `"format": "tolk"` to open the Tolk tab first

Use one URL in `documentation` for both formats or set a link for each tab

Omit a format to hide its link

```json
"documentation": {
  "tlb": { "url": "https://github.com/ilyar/tlb/blob/main/src/share/tlb/share.ts", "title": "TLB implementation" },
  "tolk": { "url": "https://github.com/ilyar/tlb/blob/main/src/share/tolk/share.ts", "title": "Tolk ABI implementation" }
}
```

After changing the [Share schema](src/share/tlb/share.tlb), regenerate its declarations

```bash
bun run gen:type
```

Use the [generator](script/type-by-schema.mjs) to write a `.d.ts` file next to another schema

```bash
node script/type-by-schema.mjs path/to/schema.tlb
```

## Share ABI

Edit [share.tolk](src/share/tolk/share.tolk), then regenerate its ABI with the pinned Tolk compiler

```bash
bun run gen:share-abi
bun run check:share-abi
```

Commit the source and generated [share.abi.json](src/share/tolk/share.abi.json) together

`bun qa` checks that they match and that both Share codecs produce the same cells

## ML-DSA-44 ABI

All three examples use the [test vector from TON PR #2671](https://github.com/ton-blockchain/ton/pull/2671) and the same verification code

| Tolk source | What the editor checks |
|---|---|
| [SnakeData](data/mldsa44-data.tolk) | Byte alignment and at most one reference per cell |
| [SnakeBytes](data/mldsa44.tolk) | 2420 bytes for the signature and 1312 bytes for the public key |
| [ByteChain](data/mldsa44-chain.tolk) | The chain of 127-byte chunks and the final bits declared by `Cell<T>` |

The [editor](src/abi-byte-chain.ts) reads the lengths from the alias names `SnakeBytes2420` and `SnakeBytes1312`

Tolk treats both aliases as `cell`

[`MLDSA44_CHKSIGNU`](https://github.com/ton-blockchain/ton/pull/2671) checks the lengths and cell layout when the contract runs

## Build and deploy

### tlbc WASM

The [tlbc workflow](.github/workflows/tlbc-wasm.yml) builds `tlbc` with Emscripten 4.0.17 and checks C++ generation before publishing

Push the patches and build scripts to a branch, then publish `@ilyar/tlbc` from that branch

```bash
gh workflow run tlbc-wasm.yml --ref "$(git branch --show-current)" -f profile=experimental -f pull_request=2593
```

The workflow downloads the [published package](https://github.com/ilyar/tlb/pkgs/npm/tlbc) and checks that it matches the build byte for byte

The [GitHub release](https://github.com/ilyar/tlb/releases) includes that archive, standalone WASM, patched sources and `SHA256SUMS`

After publication, pin the version and commit `package.json` and `bun.lock`

```bash
VERSION=$(npm view @ilyar/tlbc@experimental version)
bun add --dev --exact "@ilyar/tlbc@$VERSION"
bun install --frozen-lockfile
bun qa
```

The install script copies `tlbc.js`, `tlbc.wasm`, patches and build metadata to `public/tlbc`

The `upstream` profile builds the unmodified TON PR for comparison and publishes only to GitHub Releases

### Experimental Snake types

Open [Snake types](src/page/tlbc.html) at `/tlbc/` to compare four schemas on the same BoC

The `experimental` profile applies the [SnakeData and SnakeBytes patches](patch/tlbc) to [TON PR #2593](https://github.com/ton-blockchain/ton/pull/2593) at [e05ed9e](https://github.com/ton-blockchain/ton/tree/e05ed9eb8681d3b008b128d0feae8e2594df382d)

Use the matching patched C++ library when compiling the generated code

The playground installs [tlb-runtime 1.3.0](https://github.com/ilyar/tlb-runtime/releases/tag/preview-1.3.0-af18f2b) from GitHub Releases

The form reads `x-tlb-snake` from JSON Schema to identify binary fields and their fixed lengths

### Playground

```bash
bun run build
```

The build writes the site to `dist` and renders [the main preview](public/social/preview.svg) and [the tlbc preview](src/page/tlbc.svg) as 1200 × 600 PNG files in `dist/social`

`bun run build` and `bun run dev` download [ilyar.svg](https://github.com/ilyar/ilyar/blob/main/ilyar.svg) from `main` into `public` on each run

Git ignores the downloaded file

The [release workflow](.github/workflows/release.yml) checks the pinned version of `@ilyar/tlbc` in GitHub Packages and GitHub Releases before QA, Chromium tests, the build and the Codeberg mirror

If the package is missing, the workflow on `main` publishes it only when the build matches the pinned version

Pull requests require an existing release

GitHub Pages and Codeberg Pages receive the verified build after all checks pass

For Codeberg, set `CODEBERG_AUDIENCE` in the GitHub Actions environment `codeberg` to the audience of a Codeberg JWT integration with write access to `ilyar/tlb`

If the integration checks repository or workflow claims, use `ilyar/tlb` and `ilyar/tlb/.github/workflows/release.yml@refs/heads/main`

Configure the Codeberg `git-pages` webhook with [the Codeberg Pages site](https://ilyar.codeberg.page/tlb/) as the Site URL following the [setup guide](https://codeberg.page/)
