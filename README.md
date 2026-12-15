<p align="center">
    <img src="https://raw.githubusercontent.com/ilyar/tlb/refs/heads/main/public/social/preview.svg" alt="Decode and encode TVM cells" />
</p>

Open the [playground](https://ilyar.github.io/tlb/) and choose a sample or paste TLB or Tolk source

- Paste a BoC to decode it into JSON
- Edit Data through the form or JSON editor to encode it back into a BoC
- Choose a root type in `Decode as` when the schema allows several
- Inspect cell bits, references, depth and hashes in Fift, then copy the listing to rebuild the cells
- Export types and copy the generated declarations

## Schema formats

Use **TLB** for a TLB schema or **Tolk** for a single contract file

Paste the contents of a `.tolk` file. The playground runs [Tolk WASM](https://www.npmjs.com/package/@ton/tolk-js) in your browser. Imports from `@stdlib` work out of the box

For a project with several files, paste its ABI JSON in **Tolk**

Choose **Export types → Tolk ABI** to copy the ABI or **TLB** to convert it

Try [Counter](https://ilyar.github.io/tlb/#tolk-abi-counter), [Share](https://ilyar.github.io/tlb/#tlb-share) or [ML-DSA-44](https://ilyar.github.io/tlb/#mldsa44) to compare both formats on the same cell

Data shows ABI integers as decimal strings

Keep `$` discriminators and `kind` fields when editing JSON

TypeScript export generates types for TLB and a contract wrapper for Tolk ABI

## Binary data

Edit the signature and public key in the [ML-DSA-44 sample](https://ilyar.github.io/tlb/#mldsa44) as hex or Base64 in Form

In JSON use hex without `0x`

The [Tolk example](data/mldsa44.tolk) checks the supplied hash against the supplied public key. Running it requires a TVM with `MLDSA44_CHKSIGNU`. The playground compiles the contract and edits cells without executing it

Compare the same [`MLDSA44_CHKSIGNU` input](https://github.com/ton-blockchain/ton/pull/2671) with [SnakeBytes](https://ilyar.github.io/tlb/#mldsa44), [SnakeData](https://ilyar.github.io/tlb/#mldsa44-data) and [ByteChain](https://ilyar.github.io/tlb/#mldsa44-chain)

[Compare four schemas on the same BoC](https://ilyar.github.io/tlb/tlbc/) and export C++ with [tlbc WASM](https://github.com/ilyar/tlb/pkgs/npm/tlbc)

## Share

Share creates a link with the schema and selected editor contents, including unfinished input

Open the [Share example](https://ilyar.github.io/tlb/#tlb-share) to inspect a link payload in TLB and Tolk

## Project

[Changes](CHANGELOG.md) · [Development](DEVELOP.md) · [Contributing](CONTRIBUTING.md) · [Report a bug](https://github.com/ilyar/tlb/issues)
