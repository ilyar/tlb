import type { AbiProcessor } from './abi-processor';

let worker: Worker | undefined;
let revision = 0;
let cached: { source: string; result: Promise<string> } | undefined;
let cancel: (() => void) | undefined;

function tolkAbi(source: string): Promise<string> {
    if (source === cached?.source) return cached.result;
    cancel?.();
    const id = ++revision;
    const result = new Promise<string>((resolve, reject) => {
        worker ??= new Worker(new URL('./tolk-worker.ts', import.meta.url), { type: 'module' });
        const compiler = worker;
        const timer = setTimeout(() => compiler.postMessage({ id, source }), 180);
        cancel = () => {
            clearTimeout(timer);
            reject(new Error('Tolk source changed'));
        };
        compiler.onmessage = ({ data }) => {
            if (data.id !== id) return;
            cancel = undefined;
            if (data.error) reject(new Error(data.error));
            else resolve(data.abi);
        };
        compiler.onerror = (error) => {
            compiler.terminate();
            worker = cached = cancel = undefined;
            reject(new Error(error.message || 'Unable to load Tolk WASM'));
        };
    });
    cached = { source, result };
    return result;
}

export class TolkDocument {
    readonly processor: Promise<AbiProcessor>;
    abi?: string;

    constructor(readonly source: string) {
        this.processor = this.load();
    }

    private async load() {
        if (!this.source.trim()) throw new Error('Enter Tolk source or an ABI');
        const json = this.source.trimStart().startsWith('{');
        const [{ AbiProcessor }, abi] = await Promise.all([
            import('./abi-processor'),
            json ? this.source : tolkAbi(this.source),
        ]);
        // A contract can have a valid ABI without any serializable roots.
        if (!json) this.abi = abi;
        const processor = new AbiProcessor(abi);
        this.abi = abi;
        return processor;
    }
}
