[![tlbc@experimental with TLB examples for SnakeString, SnakeBytes, SnakeData and ByteChain](https://raw.githubusercontent.com/ilyar/tlb/main/src/page/tlbc.svg)](https://ilyar.github.io/tlb/tlbc/)

Generate C++ from TLB schemas with the WebAssembly build of `tlbc`

- [`SnakeString`](https://github.com/ton-blockchain/ton/pull/2593) stores UTF-8 text
- [`SnakeData`](https://ilyar.github.io/tlb/#snake-data) stores a variable number of bytes
- [`SnakeBytes n`](https://ilyar.github.io/tlb/#snake-bytes) stores exactly `n` bytes

## Install from GitHub Packages

```sh
cat >> .npmrc <<'EOF'
@ilyar:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
EOF
export NODE_AUTH_TOKEN="$(gh auth token -h github.com)"
npm install @ilyar/tlbc@experimental
```

Compile the generated C++ with the [matching patched TON sources](https://github.com/ilyar/tlb/releases)
