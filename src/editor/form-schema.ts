import type { JSONSchemaObject, TLBRuntime, TypeExportOptions } from '@ton-community/tlb-runtime';
import { resolveTypeGraph } from '@ton-community/tlb-runtime/dist/type-graph';

import { byteChainFields } from '../byte-chain';

export interface FormSchema extends JSONSchemaObject {
    byteLength?: number | null;
    bitWidth?: number;
    cellOf?: FormSchema;
    sliceBits?: number;
    decimalString?: boolean;
    rawAddress?: boolean;
    constructorLabel?: string;
    discriminator?: 'kind' | '$';
    properties?: Record<string, FormSchema>;
    definitions?: Record<string, FormSchema>;
    oneOf?: FormSchema[];
    anyOf?: FormSchema[];
    allOf?: FormSchema[];
}

export function tlbFormSchema<T>(runtime: TLBRuntime<T>, options: TypeExportOptions): FormSchema {
    const schema: FormSchema = runtime.toJSONSchema(options);
    const graph = resolveTypeGraph(runtime.getTypes(), runtime.lastTypeName, options, runtime.config.autoText);
    const chains = byteChainFields(runtime, graph);
    for (const [name, type] of graph.types) {
        const node = schema.definitions?.[name];
        if (!node) continue;
        node.title = type.tlbName;
        if (type.alias) continue;
        const variants = node.oneOf ?? node.anyOf ?? [node];
        for (const [index, variant] of variants.entries()) {
            const source = type.variants[index];
            if (!source) continue;
            variant.constructorLabel = source.constructorName;
            variant.discriminator = 'kind';
            for (const field of source.fields) {
                const property = variant.properties?.[field.name];
                const size = source.kind && chains.get(source.kind)?.get(field.name);
                const snake = property?.['x-tlb-snake'];
                if (property && snake && snake.kind !== 'SnakeString') {
                    const length = snake.kind === 'SnakeBytes' ? snake.length : null;
                    property.byteLength = typeof length === 'number' ? length : null;
                    property.title = field.tlbType.replace(/^\^/, '').replace(/^\((.*)\)$/, '$1');
                } else if (typeof size === 'number' && variant.properties) {
                    variant.properties[field.name] = { title: 'ByteChain ' + size, type: 'string', byteLength: size };
                } else if (property) {
                    property.title = field.tlbType.replace(/^\^/, '');
                    if (field.type.kind === 'bigint') property.bitWidth = field.type.bitWidth;
                }
            }
        }
    }
    return schema;
}
