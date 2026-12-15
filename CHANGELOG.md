# Changelog

## Unreleased

### Added

- Compile Tolk in a browser worker and export the ABI or TLB schema
- Share Tolk source with a BoC or unfinished JSON
- Compare SnakeData, SnakeBytes and ByteChain in TLB and Tolk with the [ML-DSA-44 test vector](https://github.com/ton-blockchain/ton/pull/2671)
- Publish the experimental tlbc WASM package to GitHub Packages before deploying the playground
- Compare SnakeString, SnakeData, SnakeBytes and ByteChain on the same BoC from the tlbc page
- Edit SnakeData and SnakeBytes as hex or byte arrays and export C++ with the experimental tlbc build

### Removed

- Removed Tolk from Export types. Copy the source from Schema

## 1.0.0-alpha

- Decode TVM BoC into JSON and encode edited data back into BoC
- Edit TLB schemas and original Tolk ABI documents with syntax highlighting
- Use the TLB runtime for TLB and the official Tolk codec for ABI
- Export ABI to TLB on request without replacing the source document
- Preserve large ABI integers as decimal strings and retain field discriminators
- Choose a root type and edit decoded data through a form or JSON
- Load sample schemas with prepared cells and documentation links
- Inspect cell bits, references, depth and hashes as copyable Fift
- Export JSON Schema, TypeScript, Tolk, legacy FunC, Python, Go, Kotlin, Swift and C++
- Export TLB types as `schema.d.ts` and typed encode/decode functions as `schema.ts`
- Generate C++ with built-in `SnakeString` support using a pinned build of `tlbc` for WebAssembly
- Copy schema text, JSON, generated types and Fift output
- Share explicitly tagged TLB or Tolk ABI schemas, with BoC or unfinished Data
- Inspect the same Share schema through TLB and Tolk ABI examples
- Show playground and runtime versions with commit hashes and the installed ABI codec version
