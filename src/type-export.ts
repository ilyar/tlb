import '@ton-community/tlb-runtime/type-export.js';
import type { TLBRuntime, TypeExportOptions } from '@ton-community/tlb-runtime';
import { resolveTypeGraph } from '@ton-community/tlb-runtime/dist/type-graph';

import { exportModel } from './language-export';

export function exportTypeScriptFiles<T>(runtime: TLBRuntime<T>, options: TypeExportOptions) {
    const graph = resolveTypeGraph(runtime.getTypes(), runtime.lastTypeName, options, runtime.config.autoText);
    if (!graph.root) throw new Error('Select a root type to export a codec');
    const rootType = options.rootType ?? runtime.lastTypeName;
    const decodeOptions = JSON.stringify({ rootType, ...(options.args ? { args: options.args } : {}), exact: true });
    return {
        'schema.d.ts': runtime.toTypeScript(options),
        'schema.ts': `import { runtimeBy } from '@ton-community/tlb-runtime';
import type { Cell } from '@ton/core';
import type * as Schema from './schema.d';

const schema = ${JSON.stringify(runtime.schema)};
const runtime = runtimeBy<Schema.${graph.root}>(schema, ${JSON.stringify(runtime.config)});

export function decode(cell: Cell): Schema.${graph.root} {
    return runtime.decodeCell(cell, ${decodeOptions});
}

export function encode(value: Schema.${graph.root}): Cell {
    return runtime.encodeCell(value);
}
`,
    };
}

export function exportTypes<T>(runtime: TLBRuntime<T>, format: string, options: TypeExportOptions) {
    if (format === 'typescript') return runtime.toTypeScript(options);
    if (format === 'swift' || format === 'func' || format === 'python' || format === 'go' || format === 'kotlin')
        return exportModel(runtime, format, options);
    return JSON.stringify(runtime.toJSONSchema({ ...options, title: options.rootType }), null, 2);
}
