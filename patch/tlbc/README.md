[![SnakeBytes 129 stores 127 bytes in the first cell and 2 in the last](https://raw.githubusercontent.com/ilyar/tlb/main/src/page/tlbc.svg)](https://ilyar.github.io/tlb/tlbc/)

Generate C++ from TLB schemas with the WebAssembly build of `tlbc`

- [`SnakeString`](https://github.com/ton-blockchain/ton/pull/2593) stores UTF-8 text
- [`SnakeData`](https://ilyar.github.io/tlb/#snake-data) stores a variable number of bytes
- [`SnakeBytes n`](https://ilyar.github.io/tlb/#snake-bytes) stores exactly `n` bytes

[Sign in to GitHub Packages](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry#authenticating-to-github-packages) with `read:packages`

```sh
npm install --registry=https://npm.pkg.github.com @ilyar/tlbc-wasm-snake@experimental
```

Compile the generated C++ with the [matching patched TON sources](https://github.com/ilyar/tlb/releases/tag/tlbc-%TLBC_VERSION%)
