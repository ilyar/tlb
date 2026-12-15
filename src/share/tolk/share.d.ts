import type { Cell } from '@ton/core';

export type Schema = { $: 'Schema_tlb' | 'Schema_abi' | 'Schema_tolk'; data: string };
export type Data = { $: 'Data'; data: string };
export type Boc = { $: 'Boc_cell'; data: Cell } | { $: 'Boc_hex'; data: string };
export type Payload = { $: 'Payload_none' } | { $: 'Payload_boc'; value: Boc } | { $: 'Payload_data'; value: Data };
export type Share = { $: 'Share'; schema: Schema; payload: Payload };
