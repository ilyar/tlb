<p align="center">
    <img src="https://raw.githubusercontent.com/ilyar/tlb/refs/heads/main/public/social/preview.svg" alt="Decode and encode TVM cells" />
</p>

Open the [playground](https://ilyar.github.io/tlb/) and choose a sample or paste a schema

- Paste a BoC to decode it into JSON
- Choose a root type in `Decode as` if several types match
- Edit `Data` in the form or JSON editor to rebuild the BoC
- Inspect cell bits, references, depth and hashes in Fift
- Copy the Fift listing to rebuild the cells

## Schema

Use `TLB` for a TLB schema or `Tolk` for a contract

Paste one `.tolk` file with its `@stdlib` imports or paste the ABI JSON for a project with several files

[Tolk WASM](https://www.npmjs.com/package/@ton/tolk-js) compiles the source in your browser

In Form, edit `bitsN` as hex and switch addresses between Friendly and Raw. Edit the fields of `Cell<T>` in place

In JSON, keep the decimal strings for ABI integers, the `$` discriminators and any fields named `kind`

## Export types

In the [Counter example](https://ilyar.github.io/tlb/#tolk-abi-counter), choose `Tolk ABI` to copy the ABI or `TLB` to convert it

TypeScript export generates types and a codec for TLB or a contract wrapper for Tolk ABI

## ML-DSA-44

Open [SnakeData](https://ilyar.github.io/tlb/#mldsa44-data), [SnakeBytes](https://ilyar.github.io/tlb/#mldsa44) or [ByteChain](https://ilyar.github.io/tlb/#mldsa44-chain) and switch between TLB and Tolk on the same BoC

Edit the signature and public key as hex or Base64 in `Form` or use hex without `0x` in `JSON`

Remove one byte from the signature to see which schema still accepts it

The playground compiles the [Tolk contract](data/mldsa44.tolk) and checks serialization

Signature verification requires a TVM with [`MLDSA44_CHKSIGNU`](https://github.com/ton-blockchain/ton/pull/2671)

[Compare four schemas](https://ilyar.github.io/tlb/tlbc/) and export C++ with [tlbc WASM](https://github.com/ilyar/tlb/pkgs/npm/tlbc)

## TEP-911

Open [Native TON](https://ilyar.github.io/tlb/#tep-911) or [BIP-39](https://ilyar.github.io/tlb/#tep-911-bip39) and compare the root hash in Fift with `body_hash` in [TEP-911](https://github.com/ton-blockchain/TEPs/blob/master/text/0911-post-quantum-backup-commitments.md#5-interoperability-vectors)

The root stores the ML-DSA-44 public key hash and references a cell with the SLH-DSA-SHA2-192s public key hash

## Share

Share copies a link with the active schema and BoC

If encoding fails, the link keeps the text from `Data`, including unfinished JSON

Open the [Share example](https://ilyar.github.io/tlb/#tlb-share) to inspect the link payload in TLB and Tolk

## Project

[Changes](CHANGELOG.md) · [Development](DEVELOP.md) · [Contributing](CONTRIBUTING.md) · [Report a bug](https://github.com/ilyar/tlb/issues)
