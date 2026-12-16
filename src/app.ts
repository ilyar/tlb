import { runtimeBy, Result, TLBSchemaError, type TypeExportOptions } from '@ton-community/tlb-runtime';
import type { TolkABI } from '@ton-community/tlb-runtime/tolk-abi';

import '@ton-community/tlb-runtime/type-export.js';

import type { AbiProcessor } from './abi-processor';
import { renderDataForm } from './editor/data-form';
import { tlbFormSchema } from './editor/form-schema';
import catalog from '../data/samples.json';
import { CellProcessor, defaultBoc, defaultSchema } from './cell-processor';
import { Focus, type CellData } from './processor-types';
import { CodeEditor } from './editor/code-editor';
import { setupColumnDividers } from './column-dividers';
import { bindCopy, resetCopied, setupCopyButtons, showCopied } from './copy-button';
import { CellInspector } from './cell-inspector';
import { bocPayload, decodeShareState, encodeShareState, payloadText } from './share/links';
import counter from '../data/counter.tolk?raw';
import mldsa44 from '../data/mldsa44.tolk?raw';
import mldsa44Data from '../data/mldsa44-data.tolk?raw';
import mldsa44Chain from '../data/mldsa44-chain.tolk?raw';
import tep911 from '../data/tep-911.tolk?raw';
import share from './share/tolk/share.tolk?raw';
import { TolkDocument } from './tolk-compiler';
import { withExportHeader } from './export-header';

interface Sample {
    id?: string;
    title: string;
    schema: string | TolkABI;
    boc: string;
    group?: string;
    kind?: string;
    documentation?: string | Partial<Record<'tlb' | 'tolk', { url: string; title?: string }>>;
    documentationTitle?: string;
    tolk?: string;
    format?: string;
}

const samples: Sample[] = catalog;
const sources: Record<string, string> = {
    counter,
    share,
    mldsa44,
    'mldsa44-data': mldsa44Data,
    'mldsa44-chain': mldsa44Chain,
    'tep-911': tep911,
};

function pairedSource(schema: string) {
    const sample = samples.find(
        (entry) => entry.tolk && typeof entry.schema === 'string' && entry.schema.trim() === schema.trim(),
    );
    return sample?.tolk ? sources[sample.tolk] : '';
}

function isAbi(source: string) {
    return source.trimStart().startsWith('{');
}

function sampleId(sample: Sample): string {
    return (
        sample.id ??
        sample.title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/-$/, '')
    );
}

function tabs(id: string, names: string[], selected: string, select: (name: string) => void) {
    const bar = document.getElementById(id)!;

    bar.replaceChildren(
        ...names.map((name, index) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = name;
            if (name === 'Tolk ABI' || name === 'Tolk' || name === 'FunC (Legacy)') {
                const icon = document.createElement('img');
                icon.src = import.meta.env.BASE_URL + 'icon/' + (name === 'FunC (Legacy)' ? 'func' : 'tolk') + '.svg';
                icon.alt = '';
                icon.width = icon.height = 16;
                icon.className = 'format-icon';
                button.prepend(icon);
            } else if (id === 'export-tabs') {
                const symbol =
                    { 'JSON Schema': 'json', TypeScript: 'typescript', Kotlin: 'kotlin', Python: 'python' }[name] ??
                    'code';
                const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                const use = document.createElementNS(icon.namespaceURI!, 'use');
                use.setAttribute('href', import.meta.env.BASE_URL + 'iconly.svg#ui-' + symbol);
                icon.setAttribute('class', 'format-icon');
                icon.setAttribute('width', '16');
                icon.setAttribute('height', '16');
                icon.setAttribute('aria-hidden', 'true');
                icon.append(use);
                button.prepend(icon);
            }
            const panelId = {
                TLB: 'schema-editor',
                Tolk: 'abi-editor',
                Form: 'data-form',
                JSON: 'data-editor',
            }[name];
            const panel = document.getElementById(id === 'export-tabs' ? 'type-output' : panelId!)!;
            button.id = id + '-' + index;
            button.setAttribute('role', 'tab');
            button.setAttribute('aria-controls', panel.id);
            button.setAttribute('aria-selected', String(selected === name));
            button.tabIndex = selected === name ? 0 : -1;
            if (selected === name || id !== 'export-tabs') panel.setAttribute('aria-labelledby', button.id);
            button.onclick = () => {
                for (const tab of bar.querySelectorAll('button')) {
                    tab.setAttribute('aria-selected', String(tab === button));
                    tab.tabIndex = tab === button ? 0 : -1;
                }
                panel.setAttribute('aria-labelledby', button.id);
                select(name);
            };
            button.onkeydown = (event) => {
                const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
                if (!step) return;
                event.preventDefault();
                const next = bar.querySelectorAll('button')[(index + step + names.length) % names.length];
                next.focus();
                next.click();
            };
            return button;
        }),
    );
}

export class App {
    private readonly samplePicker = document.querySelector<HTMLSelectElement>('#docs-sample')!;
    private readonly sampleSource = document.querySelector<HTMLAnchorElement>('#sample-source')!;
    private processor: CellProcessor | AbiProcessor;
    private schemaRevision = 0;
    private readonly schemaField = new CodeEditor('schema', (value) => {
        this.beginEdit();
        void this.handleSchemaChange(value, false);
        this.inspector.update(this.bocField.value);
    });
    private readonly tolkField = new CodeEditor('abi', (value) => {
        this.beginEdit();
        void this.handleSchemaChange(value, true);
        this.inspector.update(this.bocField.value);
    });
    private schemaTab = 'TLB';
    private tolkDocument?: TolkDocument;

    private async selectSchemaTab(name: string) {
        const changed = this.schemaTab !== name;
        this.schemaTab = name;
        this.refreshSampleSource();
        const abi = name === 'Tolk';
        document.getElementById('schema-editor')!.hidden = abi;
        document.getElementById('abi-editor')!.hidden = !abi;
        document.getElementById('abi-error')!.hidden = !abi;
        document.getElementById('schema-error')!.hidden = abi;
        document.getElementById('tolk-status')!.hidden = !abi;
        this.tlbcPanel.hidden = abi;
        if (abi) this.refreshTlbcReport();
        for (const option of this.typeFormat.options) {
            if (option.value === 'abi' || option.value === 'tlb') option.hidden = !abi;
            if (option.hidden && option.selected) this.typeFormat.value = 'json';
        }
        if (!changed) return;

        const revision = ++this.schemaRevision;
        this.schemaReady = false;
        this.schemaUnsupported = false;
        if (!abi && !this.schemaField.value && this.tolkDocument) {
            this.clearDataForm();
            try {
                const processor = await this.tolkDocument.processor;
                const schema = await processor.toTLB();
                if (revision !== this.schemaRevision) return;
                this.schemaField.value = schema;
            } catch (error) {
                if (revision === this.schemaRevision) {
                    if (error instanceof TLBSchemaError)
                        this.showFieldNotice(`Not supported: ${error.message}`, 'schema');
                    else this.showFieldError(error instanceof Error ? error.message : String(error), 'schema');
                    this.refreshRootInput();
                }
                return;
            }
        }
        if (abi && !this.tolkField.value.trim()) this.tolkField.value = pairedSource(this.schemaField.value);
        const source = abi ? this.tolkField.value : this.schemaField.value;
        if (abi && !source.trim()) {
            this.showFieldNotice('Not supported for this schema\nPaste Tolk source or ABI JSON', 'abi');
            this.refreshRootInput();
            return;
        }
        if (!(await this.loadSchema(source, abi))) {
            if (revision + 1 === this.schemaRevision) this.refreshRootInput();
            return;
        }
        // Decode the same cell with the selected codec
        this.typeOptions = {};
        if (this.bocField.value.trim()) this.handleBocChange(this.bocField.value);
        else this.refreshRootInput();
    }

    private async loadSchema(source: string, abi: boolean): Promise<boolean> {
        const revision = ++this.schemaRevision;
        this.refreshTlbcReport();
        this.schemaReady = false;
        this.schemaUnsupported = false;
        const status = document.getElementById('tolk-status')!;
        status.textContent = '';
        this.typeRevision++;
        this.typeError.textContent = '';
        this.typeOutput.textContent = '';
        this.copyTypes.disabled = true;
        for (const field of ['schema', 'abi', 'boc', 'data']) this.hideFieldError(field);
        try {
            let processor: CellProcessor | AbiProcessor;
            if (abi) {
                this.clearDataForm();
                const json = isAbi(source);
                status.textContent = json ? 'ABI JSON' : 'Compiling…';
                if (this.tolkDocument?.source !== source) this.tolkDocument = new TolkDocument(source);
                processor = await this.tolkDocument.processor;
                if (revision !== this.schemaRevision) return false;
                status.textContent = json ? 'ABI JSON' : '';
            } else processor = new CellProcessor(source);
            this.processor = processor;
            if (!processor.compiled.success) throw processor.compiled.error;
            this.schemaReady = true;
            return true;
        } catch (error) {
            if (revision === this.schemaRevision) {
                status.textContent = '';
                this.showFieldError(error instanceof Error ? error.message : String(error), abi ? 'abi' : 'schema');
            }
            return false;
        }
    }
    private readonly dataField = new CodeEditor('data', (value) => this.editData(value));
    private readonly form = document.getElementById('data-form')!;
    private formState?: { runtime?: object; options: string; text: string };

    private editData(value: string) {
        this.beginEdit();
        this.handleDataChange(value);
        this.inspector.update(this.bocField.value);
    }

    private clearDataForm() {
        this.form.replaceChildren();
        this.formState = undefined;
    }

    private refreshDataForm() {
        if (this.form.hidden) return;
        const compiled = this.processor.compiled;
        const runtime = this.schemaReady && compiled.success ? compiled.value : undefined;
        const options = JSON.stringify(this.typeOptions);
        const text = this.dataField.value;
        if (this.formState?.runtime === runtime && this.formState?.options === options && this.formState.text === text)
            return;
        this.formState = { runtime, options, text };
        if (!runtime) {
            this.form.textContent = this.schemaUnsupported
                ? 'Not supported in this format'
                : 'Enter a valid schema to edit the form';
            return;
        }
        try {
            const schema =
                this.processor instanceof CellProcessor
                    ? this.processor.compiled.success
                        ? tlbFormSchema(this.processor.compiled.value, this.typeOptions)
                        : {}
                    : this.processor.formSchema();
            renderDataForm(this.form, schema, text, (value) => {
                this.formState!.text = value;
                this.dataField.value = value;
                this.editData(value);
            });
        } catch {
            this.form.textContent = 'Edit this value in JSON';
        }
    }
    private readonly bocField = document.querySelector<HTMLTextAreaElement>('#boc')!;
    private readonly inspector = new CellInspector();
    private focus = Focus.boc;
    private schemaReady = true;
    private schemaUnsupported = false;
    private fragmentRevision = 0;
    private readonly rootSelect = document.querySelector<HTMLSelectElement>('#root-type')!;
    private readonly argumentsBox = document.querySelector<HTMLElement>('#root-arguments')!;

    private readonly typePanel = document.querySelector<HTMLDetailsElement>('#type-panel')!;
    private readonly typeFormat = document.querySelector<HTMLSelectElement>('#type-format')!;
    private readonly typeOutput = document.querySelector<HTMLElement>('#type-output code')!;
    private readonly typeError = document.querySelector<HTMLElement>('#type-error')!;
    private readonly copyTypes = document.querySelector<HTMLButtonElement>('#copy-types')!;
    private typeOptions: TypeExportOptions = {};
    private typeRevision = 0;
    private readonly tlbcPanel = document.querySelector<HTMLDetailsElement>('#tlbc-panel')!;
    private readonly tlbcOutput = document.getElementById('tlbc-output')!;
    private reportWorker?: Worker;
    private reportTimer?: number;

    private fitTlbcReport() {
        if (!this.tlbcPanel.open || this.tlbcPanel.hidden) return;
        const overflow = this.tlbcOutput.scrollHeight - this.tlbcOutput.clientHeight;
        this.tlbcPanel.classList.toggle('fits', this.schemaField.spareHeight >= overflow);
    }

    private refreshTlbcReport() {
        clearTimeout(this.reportTimer);
        this.reportWorker?.terminate();
        this.reportWorker = undefined;
        const schema = this.schemaField.value;
        this.tlbcOutput.textContent = '';
        if (!this.tlbcPanel.open || this.tlbcPanel.hidden || !schema.trim()) return;
        this.tlbcOutput.textContent = 'Checking…';
        this.reportTimer = window.setTimeout(() => {
            const worker = new Worker(import.meta.env.BASE_URL + 'tlbc-worker.js');
            this.reportWorker = worker;
            const finish = (text: string) => {
                worker.terminate();
                if (this.reportWorker !== worker) return;
                this.reportWorker = undefined;
                this.tlbcOutput.textContent = text;
                this.tlbcOutput.scrollTop = 0;
                this.fitTlbcReport();
            };
            worker.onmessage = ({ data }) => finish(data.error ?? data.text);
            worker.onerror = (event) => finish(event.message || 'Unable to run tlbc');
            worker.postMessage({ schema, report: true });
        }, 250);
    }

    private cppWorker?: Worker;
    private async refreshTypes() {
        queueMicrotask(() => this.refreshDataForm());
        const revision = ++this.typeRevision;
        this.typeOutput.textContent = '';
        this.typeError.textContent = '';
        this.typeError.classList.remove('field-notice');
        this.typeError.classList.add('field-error');
        this.copyTypes.disabled = true;
        resetCopied(this.copyTypes);
        this.cppWorker?.terminate();
        const label =
            this.schemaTab === 'Tolk' && this.typeFormat.value === 'typescript'
                ? 'TypeScript contract wrapper'
                : this.typeFormat.selectedOptions[0].text;
        tabs('export-tabs', this.typeFormat.value === 'cpp' ? [] : [label], label, () => {});
        if (!this.typePanel.open) return;
        try {
            const format = this.typeFormat.value;
            if (this.schemaTab === 'Tolk' && format === 'abi' && this.tolkDocument?.abi) {
                const source = this.tolkDocument?.abi;
                const { highlightExport } = await import('./editor/export-highlight');
                if (revision !== this.typeRevision) return;
                this.typeOutput.innerHTML = highlightExport(source, 'json');
                this.copyTypes.disabled = false;
                return;
            }
            if (!this.schemaReady && this.schemaUnsupported) {
                this.typeError.classList.replace('field-error', 'field-notice');
                this.typeError.textContent = 'Not supported in this format';
                return;
            }
            if (!this.schemaReady) throw new Error('Enter a valid schema to export types');
            const processor = this.processor;
            if (!(processor instanceof CellProcessor) && this.typeFormat.value === 'typescript') {
                const { highlightExport } = await import('./editor/export-highlight');
                if (revision !== this.typeRevision) return;
                this.typeOutput.innerHTML = highlightExport(
                    withExportHeader(processor.contractWrapper(), 'typescript', true),
                    'typescript',
                );
                this.copyTypes.disabled = false;
                return;
            }
            const schema = processor instanceof CellProcessor ? this.schemaField.value : await processor.toTLB();
            if (revision !== this.typeRevision) return;
            if (format === 'tlb') {
                this.typeOutput.textContent = schema;
                this.copyTypes.disabled = false;
                return;
            }
            if (this.typeFormat.value === 'cpp') {
                const { highlightExport } = await import('./editor/export-highlight');
                if (revision !== this.typeRevision) return;
                const worker = new Worker(import.meta.env.BASE_URL + 'tlbc-worker.js');
                this.cppWorker = worker;
                worker.onmessage = ({ data }) => {
                    worker.terminate();
                    if (revision !== this.typeRevision) return;
                    if (data.error) {
                        this.typeError.textContent = data.error;
                        return;
                    }
                    const files = Object.keys(data.files);
                    const show = (name: string) => {
                        this.typeOutput.innerHTML = highlightExport(withExportHeader(data.files[name], 'cpp'), 'cpp');
                        this.copyTypes.disabled = false;
                        resetCopied(this.copyTypes);
                    };
                    tabs('export-tabs', files, files[0], show);
                    show(files[0]);
                };
                worker.onerror = (event) => {
                    worker.terminate();
                    if (revision === this.typeRevision)
                        this.typeError.textContent = event.message || 'Unable to run tlbc';
                };
                worker.postMessage({ schema });
                return;
            }
            const compiled =
                processor instanceof CellProcessor
                    ? processor.compiled
                    : { success: true as const, value: runtimeBy<unknown>(schema) };
            if (!compiled.success) throw compiled.error;
            const [{ exportTypes, exportTypeScriptFiles }, { highlightExport }] = await Promise.all([
                import('./type-export'),
                import('./editor/export-highlight'),
            ]);
            if (revision !== this.typeRevision) return;
            const options = {
                rootType: compiled.value.lastTypeName,
                ...(processor instanceof CellProcessor ? this.typeOptions : {}),
            };
            if (format === 'typescript') {
                const files = exportTypeScriptFiles(compiled.value, options);
                const names = Object.keys(files) as (keyof typeof files)[];
                const show = (name: string) => {
                    const source = withExportHeader(
                        files[name as keyof typeof files],
                        name === 'schema.ts' ? 'typescript-wrapper' : 'typescript',
                    );
                    this.typeOutput.innerHTML = highlightExport(source, 'typescript');
                    this.copyTypes.disabled = false;
                    resetCopied(this.copyTypes);
                };
                tabs('export-tabs', names, names[0], show);
                show(names[0]);
                return;
            }
            const source = withExportHeader(exportTypes(compiled.value, format, options), format);
            this.typeOutput.innerHTML = highlightExport(source, format);
            this.copyTypes.disabled = false;
        } catch (error) {
            if (revision === this.typeRevision) {
                const unsupported = !(this.processor instanceof CellProcessor) && error instanceof TLBSchemaError;
                if (unsupported) this.typeError.classList.replace('field-error', 'field-notice');
                this.typeError.textContent =
                    (unsupported ? 'Not supported: ' : '') + (error instanceof Error ? error.message : String(error));
            }
        }
    }

    constructor() {
        this.processor = new CellProcessor('');
        setupColumnDividers();
        this.setupSamplePicker();
        this.setupEventListeners();
        void this.openFragment();
        window.addEventListener('hashchange', () => void this.openFragment());
    }

    private setupSamplePicker() {
        const groups = new Map<string, HTMLOptGroupElement>();
        for (const [i, sample] of samples.entries()) {
            const option = new Option(sample.title, String(i));
            if (!sample.group) {
                this.samplePicker.add(option);
                continue;
            }
            let group = groups.get(sample.group);
            if (!group) {
                group = document.createElement('optgroup');
                group.label = sample.group;
                groups.set(sample.group, group);
                this.samplePicker.append(group);
            }
            group.append(option);
        }
        this.samplePicker.addEventListener('change', () => {
            const sample = samples[Number(this.samplePicker.value)];
            window.history.pushState(null, '', '#' + sampleId(sample));
            this.openFragment();
        });
    }

    private refreshSampleSource() {
        const sample = this.samplePicker.value === '' ? undefined : samples[Number(this.samplePicker.value)];
        const documentation = sample?.documentation;
        const link =
            typeof documentation === 'string'
                ? { url: documentation, title: sample?.documentationTitle || `Open ${sample?.title} in TON Docs` }
                : documentation?.[this.schemaTab === 'Tolk' ? 'tolk' : 'tlb'];
        this.sampleSource.hidden = !link;
        if (link) {
            this.sampleSource.href = link.url;
            this.sampleSource.textContent =
                link.title?.trim() || sample?.documentationTitle?.trim() || `Open ${sample?.title} documentation`;
        } else {
            this.sampleSource.removeAttribute('href');
            this.sampleSource.textContent = '';
        }
    }

    private clearShareFeedback() {
        document.querySelector<HTMLElement>('#share-status')!.textContent = '';
        document.querySelector<HTMLInputElement>('#share-link')!.hidden = true;
    }

    private async openFragment() {
        const revision = ++this.fragmentRevision;
        this.clearShareFeedback();
        const fragment = window.location.hash.slice(1);
        const shared = await decodeShareState(fragment);
        if (revision !== this.fragmentRevision || window.location.hash.slice(1) !== fragment) return;
        const index = samples.findIndex((entry) => sampleId(entry) === (fragment || 'counter'));
        const sample = samples[index];
        const source =
            shared?.schema.data ??
            (sample?.format === 'tolk' && sample.tolk ? sources[sample.tolk] : sample?.schema) ??
            defaultSchema;
        const schema = typeof source === 'string' ? source : JSON.stringify(source, null, 2);
        const content = shared ? payloadText(shared.payload) : '';
        const isData = shared?.payload.kind === 'Payload_data';
        const boc = shared ? (isData ? '' : content) : (sample?.boc ?? defaultBoc);
        this.samplePicker.value = sample ? String(index) : '';
        this.typeOptions = {};
        this.focus = Focus.boc;
        const abi = shared ? shared.schema.kind !== 'Schema_tlb' : sample?.format === 'tolk' || isAbi(schema);
        this.schemaField.value = abi ? '' : schema;
        this.tolkField.value = abi ? schema : '';
        this.tolkDocument = undefined;
        this.schemaTab = abi ? 'Tolk' : 'TLB';
        this.refreshSampleSource();
        document.querySelectorAll<HTMLButtonElement>('#schema-tabs button')[abi ? 0 : 1].click();
        this.bocField.value = boc;
        this.dataField.value = isData ? content : '';
        const expected = this.schemaRevision + 1;
        const ready = await this.loadSchema(schema, abi);
        if (expected !== this.schemaRevision) return;
        if (revision !== this.fragmentRevision) {
            if (ready) this.applyCurrentInput();
            return;
        }
        if (ready) {
            const decoded = this.processor.updateBoc(boc);
            this.handleResult(decoded, 'data');
            if (!decoded.success) this.dataField.value = '';
        } else this.dataField.value = '';
        this.bocField.value = boc;
        this.inspector.update(boc);
        this.refreshRootInput();
        if (isData) {
            this.handleDataChange(content);
            this.inspector.update(this.bocField.value);
        }
        const choice = this.processor.choices.findIndex(
            (entry) =>
                entry.value &&
                typeof entry.value === 'object' &&
                ('kind' in entry.value ? entry.value.kind : '$' in entry.value ? entry.value.$ : undefined) ===
                    sample?.kind,
        );
        if (choice >= 0) {
            this.rootSelect.value = String(choice);
            this.showChoice();
        }
        if (isData) {
            this.dataField.value = content;
            if (
                !this.processor.compiled.success ||
                document.getElementById('data-error')!.textContent ||
                !content.trim()
            )
                document.getElementById('data-tabs-1')!.click();
        }
    }

    private async share(mode: 'schema' | 'boc' | 'data') {
        this.clearShareFeedback();
        const revision = ++this.fragmentRevision;
        const status = document.querySelector<HTMLElement>('#share-status')!;
        const button = document.querySelector<HTMLButtonElement>(mode === 'boc' ? '#share' : '#share-' + mode)!;
        const url = new URL(window.location.href);
        url.search = '';
        const link = encodeShareState({
            kind: 'Share',
            schema: {
                kind:
                    this.schemaTab === 'TLB'
                        ? 'Schema_tlb'
                        : isAbi(this.tolkField.value)
                          ? 'Schema_abi'
                          : 'Schema_tolk',
                data: this.schemaTab === 'Tolk' ? this.tolkField.value : this.schemaField.value,
            },
            payload:
                (this.focus === Focus.data || !!this.dataField.value.trim()) &&
                (!this.schemaReady || !this.bocField.value.trim())
                    ? { kind: 'Payload_data', value: { kind: 'Data', data: this.dataField.value } }
                    : bocPayload(this.bocField.value),
        }).then((encoded) => {
            url.hash = encoded;
            if (revision === this.fragmentRevision) window.history.replaceState(null, '', url);
            return url.href;
        });

        // Safari requires clipboard.write during the click, before compression finishes
        const clipboard = navigator.clipboard;
        const copy = async () => {
            if (clipboard?.write && typeof window.ClipboardItem !== 'undefined') {
                const text = link.then((href) => new Blob([href], { type: 'text/plain' }));
                // A rejected write can leave the clipboard item unread
                void text.catch(() => {});
                await clipboard.write([new window.ClipboardItem({ 'text/plain': text })]);
            } else if (clipboard?.writeText) {
                await clipboard.writeText(await link);
            } else {
                return false;
            }
            return true;
        };

        try {
            const [href, copied] = await Promise.all([link, copy().catch(() => false)]);
            if (revision !== this.fragmentRevision) return;
            if (!copied) {
                const field = document.querySelector<HTMLInputElement>('#share-link')!;
                field.value = href;
                field.hidden = false;
                field.select();
            }
            if (copied) showCopied(button, 'Link copied to clipboard');
            status.classList.remove('field-error');
            status.textContent = copied ? '' : 'Copy this link';
            if (href.length > 4000) status.textContent += ' · Link exceeds 4,000 characters';
        } catch (error) {
            if (revision === this.fragmentRevision) {
                status.classList.add('field-error');
                status.textContent = error instanceof Error ? error.message : 'Unable to create share link';
            }
        }
    }

    private setupEventListeners() {
        setupCopyButtons();
        tabs('data-tabs', ['Form', 'JSON'], 'Form', (name) => {
            this.form.hidden = name !== 'Form';
            document.getElementById('data-editor')!.hidden = name !== 'JSON';
            this.refreshDataForm();
        });
        const schemaEditor = () => (this.schemaTab === 'Tolk' ? this.tolkField : this.schemaField);
        bindCopy(
            'schema',
            () => schemaEditor().value,
            () => schemaEditor().selectAll(),
        );
        bindCopy(
            'boc',
            () => this.bocField.value,
            () => this.bocField.select(),
        );
        bindCopy(
            'data',
            () => this.dataField.value,
            () => {
                document.getElementById('data-tabs-1')!.click();
                this.dataField.selectAll();
            },
        );
        bindCopy(
            'cells',
            () => this.inspector.text,
            () => this.inspector.selectText(),
        );
        tabs('schema-tabs', ['Tolk', 'TLB'], this.schemaTab, (name) => void this.selectSchemaTab(name));
        this.typePanel.addEventListener('toggle', () => void this.refreshTypes());
        this.tlbcPanel.addEventListener('toggle', () => this.refreshTlbcReport());
        new window.ResizeObserver(() => this.fitTlbcReport()).observe(this.tlbcPanel.parentElement!);
        this.typeFormat.addEventListener('change', () => void this.refreshTypes());
        this.copyTypes.addEventListener('click', async () => {
            const revision = this.typeRevision;
            try {
                await navigator.clipboard.writeText(this.typeOutput.textContent ?? '');
                if (revision === this.typeRevision) showCopied(this.copyTypes, 'Code copied to clipboard');
            } catch {
                if (revision !== this.typeRevision) return;
                window.getSelection()?.selectAllChildren(this.typeOutput);
                this.typeError.textContent = 'Copy the selected text';
            }
        });
        document.querySelector('#share-schema')!.addEventListener('click', () => this.share('schema'));
        document.querySelector('#share')!.addEventListener('click', () => this.share('boc'));
        document.querySelector('#share-data')!.addEventListener('click', () => this.share('data'));
        this.rootSelect.addEventListener('change', () => {
            this.beginEdit();
            this.showChoice();
        });
        this.bocField.addEventListener('input', () => {
            this.beginEdit();
            this.handleBocChange(this.bocField.value);
            this.inspector.update(this.bocField.value);
        });
    }

    private beginEdit() {
        this.fragmentRevision++;
        this.clearShareFeedback();
        if (!window.location.hash) return;
        window.history.pushState(null, '', window.location.pathname + window.location.search);
        this.samplePicker.value = '';
        this.sampleSource.hidden = true;
        this.sampleSource.removeAttribute('href');
    }

    private refreshRootInput() {
        const choices = this.schemaReady ? this.processor.choices : [];
        const current = choices[this.processor.defaultChoice];
        if (choices.length) this.typeOptions = current ? { rootType: current.root, args: current.resolvedArgs } : {};
        void this.refreshTypes();
        const group = this.rootSelect.parentElement!;
        group.hidden = choices.length < 2;
        this.argumentsBox.hidden = true;
        this.argumentsBox.replaceChildren();
        this.rootSelect.replaceChildren();
        if (!current) this.rootSelect.add(new Option('Automatic', ''));
        for (const [i, choice] of choices.entries()) this.rootSelect.add(new Option(choice.label, String(i)));
        if (current) {
            this.rootSelect.value = String(this.processor.defaultChoice);
            if (!Object.hasOwn(current, 'value')) this.showChoice();
        }
    }

    private showChoice() {
        const index = this.rootSelect.value === '' ? -1 : Number(this.rootSelect.value);
        const choice = this.processor.choices[index];
        this.argumentsBox.replaceChildren();
        this.argumentsBox.hidden = true;
        this.dataField.value = '';
        this.hideFieldError('data');
        this.typeOptions = choice ? { rootType: choice.root, args: choice.resolvedArgs } : {};
        void this.refreshTypes();
        if (!choice) return;
        if (!(this.processor instanceof CellProcessor) || Object.hasOwn(choice, 'value')) {
            this.handleResult(this.processor.selectChoice(index), 'data');
            return;
        }
        const inputs = new Map<number, HTMLInputElement>();
        for (const [position, arg] of choice.args.entries()) {
            if (typeof arg === 'number') continue;
            const label = document.createElement('label');
            label.textContent = choice.root + ' argument ' + arg + ' ';
            const input = document.createElement('input');
            input.type = 'number';
            input.min = '0';
            input.step = '1';
            inputs.set(position, input);
            label.append(input);
            this.argumentsBox.append(label);
            input.addEventListener('input', () => {
                this.dataField.value = '';
                this.hideFieldError('data');
                this.typeOptions = { rootType: choice.root };
                void this.refreshTypes();
                if ([...inputs.values()].some((field) => !field.value || !field.validity.valid)) return;
                const args = choice.args.map((item, i) =>
                    typeof item === 'number' ? item : inputs.get(i)!.valueAsNumber,
                );
                this.typeOptions = { rootType: choice.root, args };
                void this.refreshTypes();
                this.handleResult(this.processor.selectChoice(index, args), 'data');
            });
        }
        this.argumentsBox.hidden = false;
    }

    private async handleSchemaChange(newSchema: string, abi: boolean) {
        if (abi) this.schemaField.value = '';
        else {
            this.tolkField.value = '';
            this.tolkDocument = undefined;
        }
        this.samplePicker.value = '';
        this.sampleSource.hidden = true;
        this.sampleSource.removeAttribute('href');
        this.typeOptions = {};
        const revision = this.schemaRevision + 1;
        const ready = await this.loadSchema(newSchema, abi);
        if (revision !== this.schemaRevision) return;
        if (!ready) {
            this.formState = undefined;
            this.form.textContent = 'Enter a valid schema to edit the form';
            void this.refreshTypes();
            return;
        }
        this.applyCurrentInput();
    }

    private applyCurrentInput() {
        if (this.focus === Focus.data) this.handleDataChange(this.dataField.value);
        else this.handleBocChange(this.bocField.value);
        this.inspector.update(this.bocField.value);
    }

    private handleBocChange(newBoc: string) {
        this.focus = Focus.boc;
        if (!this.schemaReady) {
            if (!this.schemaUnsupported) this.dataField.value = '';
            return;
        }
        const result = this.processor.updateBoc(newBoc);
        if (!result.success) this.dataField.value = '';
        this.hideFieldError('boc');
        this.handleResult(result, 'data');
        this.refreshRootInput();
    }

    private handleDataChange(newData: string) {
        this.focus = Focus.data;
        if (!this.schemaReady) {
            if (!this.schemaUnsupported) this.bocField.value = '';
            return;
        }
        const result = this.processor.updateData(newData);
        this.refreshRootInput();
        this.hideFieldError('boc');
        if (!result.success) this.bocField.value = '';
        // Preserve whitespace and the current selection in the JSON editor
        if (result.success) {
            this.hideFieldError('data');
            this.bocField.value = result.value.boc;
        } else {
            this.showFieldError(result.error.message, 'data');
        }
    }

    private handleResult(result: Result<CellData>, field: string) {
        if (result.success) {
            this.hideFieldError(field);
            this.bocField.value = result.value.boc;
            this.dataField.value = result.value.data;
        } else {
            this.showFieldError(result.error.message, field);
        }
    }

    private showFieldNotice(message: string, field: 'schema' | 'abi') {
        this.schemaUnsupported = true;
        const notice = document.getElementById(field + '-error')!;
        notice.classList.replace('field-error', 'field-notice');
        notice.textContent = message;
        document.getElementById(field)!.removeAttribute('aria-invalid');
    }

    private showFieldError(message: string, field: string) {
        const errorSpan = document.getElementById(field + '-error')!;
        const editor = document.getElementById(field)!;
        errorSpan.classList.remove('field-notice');
        errorSpan.classList.add('field-error');
        const overflow = /^Encode bitLength is too small for a value (-?\d+)\. Got (\d+)$/.exec(message);
        if (overflow && Number(overflow[2]) <= 1023) {
            const [, value, bits] = overflow;
            const max = (1n << BigInt(bits)) - 1n;
            errorSpan.textContent = `Value ${value} is outside the uint${bits} range of 0 to ${max}`;
        } else {
            errorSpan.textContent = message;
        }
        editor.setAttribute('aria-invalid', 'true');
    }

    private hideFieldError(field: string) {
        const status = document.getElementById(field + '-error')!;
        status.textContent = '';
        status.classList.remove('field-notice');
        status.classList.add('field-error');
        document.getElementById(field)!.removeAttribute('aria-invalid');
    }
}

new App();
