# Share: one schema, two codecs

Open the [Share example](https://ilyar.github.io/tlb/#tlb-share) and switch from TLB to Tolk to compare the decoded data and cell hash

All three Share buttons save the active schema and BoC

If encoding fails, the link keeps the text from `Data`

## Schema tags

A referenced `SnakeString` holds the original text

| Tag | Schema |
|---|---|
| `01` | TLB |
| `10` | Tolk ABI JSON |
| `11` | Tolk source |

## Codecs

Both implementations expose `encodeShareCell(value): Cell` and `decodeShareCell(cell): Share` and reject trailing bits and references in the root

| Implementation | Schema | Library | Discriminator |
|---|---|---|---|
| [TLB](tlb/share.ts) | [share.tlb](tlb/share.tlb) | [TLB Runtime](https://www.npmjs.com/package/@ton-community/tlb-runtime) | `kind` |
| [Tolk](tolk/share.ts) | [share.tolk](tolk/share.tolk) | [Tolk ABI codec](https://www.npmjs.com/package/@ton/tolk-abi-to-typescript) | `$` |

The [tests](tolk/share.test.ts) compare cell hashes for each schema tag and payload variant

The [link codec](links.ts) uses TLB for all `#share=` links and delegates compression and base64url encoding to [transport.ts](transport.ts)

Legacy `#tlb=` and `#schema=…&boc=…` links are unsupported

## Update the schema

After editing [share.tlb](tlb/share.tlb) and [share.tolk](tolk/share.tolk), regenerate the [types](tlb/share.d.ts) and [ABI](tolk/share.abi.json) from the repository root

```bash
bun run gen:type
bun run gen:share-abi
bun run check:share-abi
```

`bun qa` checks the generated files and runs the codec tests
