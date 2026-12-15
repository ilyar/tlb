import { runTolkCompiler } from '@ton/tolk-js';

export async function compileTolk(source: string): Promise<string> {
    const entrypointFileName = 'schema.tolk';
    const result = await runTolkCompiler({
        entrypointFileName,
        colorizeErrors: false,
        fsReadCallback(path) {
            if (path === entrypointFileName) return source;
            throw new Error('Only @stdlib imports are available in the playground');
        },
    });
    if (result.status === 'error') throw new Error(result.message);
    return JSON.stringify(result.abiJson, null, 2);
}
