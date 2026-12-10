# TLB Runtime: local development

## Run

Use Node.js 24 and Bun 1.4.5, as configured in [package.json](package.json) and [CI](.github/workflows/build.yml)

Run from the repository root:

```bash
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

[CellProcessor](src/cell-processor.ts) handles TLB, [AbiProcessor](src/abi-processor.ts) loads dynamically for source ABI and reuses a `DynamicCtx` until the document changes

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

For a TLB preset with an existing ABI example, set `abiSample` to that example’s ID, the editor opens its original ABI when switching formats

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

## Build and deploy

### WASM compiler

The [tlbc workflow](.github/workflows/tlbc-wasm.yml) builds TON's `tlbc` with Emscripten 4.0.17 and checks builtin `SnakeString` support before publishing

The default source is [TON PR 2593](https://github.com/ton-blockchain/ton/pull/2593), the package version combines the latest ancestor release, PR number and short commit hash, for example `2026.8.0+pr.2593.e05ed9e`

The full source commit, base release and PR link are recorded in `source.json`, versions are computed from Git history without a fallback base version

```bash
gh workflow run tlbc-wasm.yml -f pull_request=2593
```

The release contains an npm archive for `@ilyar/tlbc-wasm`, a standalone WASM archive, matching sources and `SHA256SUMS`, existing releases are not overwritten

`package.json` pins the npm archive URL, Bun locks its integrity and the install script copies its compiler files to `public/tlbc`

To update the compiler, publish a new source revision, change the dependency URL, run `bun install` and `bun qa`

`SnakeString` is builtin in this compiler, sample schemas do not need a replacement constructor

### Playground

```bash
bun run build
```

The build writes the site to `dist`, including its social preview

`bun run build` and `bun run dev` download [ilyar.svg](https://github.com/ilyar/ilyar/blob/main/ilyar.svg) from `main` into `public`, the generated file is ignored by Git and requires network access to refresh

The [release workflow](.github/workflows/release.yml) deploys GitHub Pages after QA, Chromium tests and the build pass, it also mirrors pushes to `main` and publishes the verified artifact to Codeberg

For Codeberg, set `CODEBERG_AUDIENCE` in the GitHub Actions environment `codeberg` to the audience of a Codeberg JWT integration with write access to `ilyar/tlb`

If the integration checks repository or workflow claims, use `ilyar/tlb` and `ilyar/tlb/.github/workflows/release.yml@refs/heads/main`

Configure the Codeberg `git-pages` webhook with Site URL `https://ilyar.codeberg.page/tlb/`, see [Codeberg Pages setup](https://codeberg.page/)
