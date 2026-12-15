<p align="center">
    <img src="https://raw.githubusercontent.com/ilyar/tlb/refs/heads/main/public/social/preview.svg" alt="TLB playground for decode and encode TVM cells" />
</p>

Open the [playground](https://ilyar.github.io/tlb/) and choose a sample or paste a TLB schema or Tolk ABI

- Paste a BoC to decode it into JSON
- Edit Data through the form or JSON editor to encode it back into a BoC
- Use Decode as to select a root type, TLB infers the type and ABI uses message and storage types
- Inspect cell bits, references, depth and hashes in Fift, then copy the listing to rebuild the cells
- Export types and copy the generated declarations

## Schema formats

The active schema tab selects the codec: TLB uses the TLB runtime, Tolk ABI uses the official Tolk codec

Switching from ABI to TLB converts the schema on request and decodes the current cell with the TLB runtime, the original ABI remains available in its tab

If conversion fails, return to Tolk ABI to continue with the original document

To use ABI with a TLB schema, open the original contract ABI in the Tolk ABI tab

ABI integers appear as decimal strings in Data, keep `$` discriminators and any `kind` fields when editing

Edit the signature and public key in the [ML-DSA-44 sample](https://ilyar.github.io/tlb/#mldsa44) as hex or Base64 in Form, use hex without `0x` in JSON

Compare the same MLDSA44_CHKSIGNU input with [SnakeBytes](https://ilyar.github.io/tlb/#mldsa44), [SnakeData](https://ilyar.github.io/tlb/#mldsa44-data) and [ByteChain](https://ilyar.github.io/tlb/#mldsa44-chain)

TypeScript export produces types for TLB or a contract wrapper for ABI, other exports use the TLB model

## Share

Share creates a link with the schema and selected editor contents, including unfinished input

Open the [TLB Share example](https://ilyar.github.io/tlb/#tlb-share) to inspect a link payload, switch to Tolk ABI to open the equivalent ABI document

## Project

[Changes](CHANGELOG.md) · [Development](DEVELOP.md) · [Contributing](CONTRIBUTING.md) · [Report a bug](https://github.com/ilyar/tlb/issues)
