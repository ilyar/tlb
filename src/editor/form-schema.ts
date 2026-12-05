import type { JSONSchemaObject, TLBRuntime, TypeExportOptions } from '@ton-community/tlb-runtime';
import { resolveTypeGraph } from '@ton-community/tlb-runtime/dist/type-graph';

export interface FormSchema extends JSONSchemaObject {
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
                if (property) property.title = field.tlbType.replace(/^\^/, '');
            }
        }
    }
    return schema;
}
