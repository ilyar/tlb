# TLB Runtime: local development

## Run

Use Node.js 24 and Bun 1.4.5, as configured in [package.json](package.json) and [CI](.github/workflows/build.yml)

Run from the repository root

```bash
export NODE_AUTH_TOKEN="$(gh auth token -h github.com)"
bun install --frozen-lockfile
bun run dev
```

Open the address printed next to `Local:`, normally http://127.0.0.1:5173/, and keep the terminal open

Press `Ctrl+C` to stop the server, restart it after upgrading Vite

## Check

`bun install` configures the Git pre-commit hook to run `bun qa`, failed checks block the commit

Install Playwright browsers once:

```bash
bun run test:e2e:install
```

Run before submitting code changes:

```bash
bun run lint
bun run test --runInBand
bun run test:e2e
```

The [E2E configuration](playwright.config.ts) builds the app and tests it in Chromium, Firefox and WebKit, CI runs Chromium

To test an already running dev server:

```bash
PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173/ bun run test:e2e:chromium
```

Use the actual dev server address if Vite selects another port

## Codecs

[CellProcessor](src/cell-processor.ts) handles TLB

[TolkDocument](src/tolk-compiler.ts) loads [Tolk WASM](src/tolk-worker.ts) on the first Tolk source. The worker compiles a single file with the bundled standard library. ABI JSON skips compilation

[AbiProcessor](src/abi-processor.ts) reuses the same `DynamicCtx` while you edit BoC or Data

The active schema tab selects the editor codec, link envelopes always use the TLB runtime

The [Share example](src/share/README.md) contains only the fixed Share schema and its TLB and Tolk ABI implementations

General editor processing, JSON conversion and shared editor types live outside `src/share`

Both codecs share `Cell` from `@ton/core`, ABI decoding checks the remainder of the same slice with `endParse()`

ABI JSON uses decimal strings for integers, hydration restores `bigint` according to `unique_types` before encoding

ABI to TLB conversion loads separately for exports, conversion failures stay in the requested view

The footer reads installed package versions at build time in [vite.config.ts](vite.config.ts)

## Samples and generated types

Add presets to [data/samples.json](data/samples.json), following [data/schema.json](data/schema.json)

Each preset requires `title`, `schema` and `boc`, the schema accepts a TLB string or a Tolk ABI 1.0 object

Set `tolk` to a source key from [app.ts](src/app.ts) to pair a TLB sample with a Tolk file. Add `"format": "tolk"` to open the Tolk tab first

`documentation` accepts one URL for both formats or separate `tlb` and `tolk` entries with `url` and optional `title`, a missing format entry hides the link

```json
"documentation": {
  "tlb": { "url": "https://github.com/ilyar/tlb/blob/main/src/share/tlb/share.ts", "title": "TLB implementation" },
  "tolk": { "url": "https://github.com/ilyar/tlb/blob/main/src/share/tolk/share.ts", "title": "Tolk ABI implementation" }
}
```


After changing the [Share schema](src/share/tlb/share.tlb), regenerate its declarations:

```bash
bun run gen:type
```

For another schema, use the [generator](script/type-by-schema.mjs), which writes a sibling `.d.ts` file:

```bash
node script/type-by-schema.mjs path/to/schema.tlb
```

## Share ABI

Edit [share.tolk](src/share/tolk/share.tolk), then regenerate its ABI with the pinned Tolk compiler:

```bash
bun run gen:share-abi
bun run check:share-abi
```

Commit the source and generated `share.abi.json` together, `bun qa` checks that they match and that both Share codecs produce the same cells

## ML-DSA-44 ABI

The three Tolk contracts use the same test vector and verification code. Only the field types change.

- [SnakeData](data/mldsa44-data.tolk) accepts variable-length byte chains in the editor
- [SnakeBytes](data/mldsa44.tolk) uses plain cell aliases. The editor reads the byte count from `SnakeBytes2420` and `SnakeBytes1312`
- [ByteChain](data/mldsa44-chain.tolk) describes each 127-byte chunk and the final bits with `Cell<T>`

The alias names are a playground convention. Tolk treats them as cells. The TVM instruction checks the chain layout and lengths during verification.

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

`bun run build` and `bun run dev` download [ilyar.svg](https://github.com/ilyar/ilyar/blob/main/ilyar.svg) from `main` into `public`, the generated file is ignored by Git and requires network access to refresh

The [release workflow](.github/workflows/release.yml) checks the pinned version of `@ilyar/tlbc` in GitHub Packages and GitHub Releases before QA, Chromium tests, the build and the Codeberg mirror

If the package is missing, the workflow on `main` publishes it only when the build matches the pinned version

Pull requests require an existing release

GitHub Pages and Codeberg Pages receive the verified build after all checks pass

For Codeberg, set `CODEBERG_AUDIENCE` in the GitHub Actions environment `codeberg` to the audience of a Codeberg JWT integration with write access to `ilyar/tlb`

If the integration checks repository or workflow claims, use `ilyar/tlb` and `ilyar/tlb/.github/workflows/release.yml@refs/heads/main`

Configure the Codeberg `git-pages` webhook with Site URL `https://ilyar.codeberg.page/tlb/`, see [Codeberg Pages setup](https://codeberg.page/)
