import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

import { test, expect } from '@playwright/test';
import { Address, beginCell, Cell } from '@ton/core';

import counterAbi from '../src/fixtures/counter.abi.json' with { type: 'json' };
import aliasAddress from '../src/fixtures/alias-address.abi.json' with { type: 'json' };

const require = createRequire(import.meta.url);
const codecVersion = JSON.parse(
    readFileSync(require.resolve('@ton/tolk-abi-to-typescript/package.json'), 'utf8'),
).version;
const runtimeVersion = JSON.parse(
    readFileSync(require.resolve('@ton-community/tlb-runtime/package.json'), 'utf8'),
).version;
const runtimeArchive = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).devDependencies[
    '@ton-community/tlb-runtime'
];
const runtimeHash = new URL(runtimeArchive).pathname.split('/').at(-2)!.split('-').at(-1)!.slice(0, 7);
const tlbcVersion = JSON.parse(readFileSync(require.resolve('@ilyar/tlbc/package.json'), 'utf8')).version;

function shareLink(schema: unknown, boc: string) {
    const source = typeof schema === 'string' ? schema : JSON.stringify(schema);
    const envelope = beginCell()
        .storeUint(1, 8)
        .storeUint(typeof schema === 'string' ? 1 : 2, 2)
        .storeRef(beginCell().storeStringTail(source));
    if (boc) envelope.storeUint(1, 2).storeUint(1, 2).storeRef(Cell.fromBase64(boc));
    else envelope.storeUint(0, 2);
    return './#share=' + envelope.endCell().toBoc({ idx: false, crc32: false }).toString('base64url');
}

test('loads the ABI codec only when opening ABI and displays installed versions', async ({ page }) => {
    const workers: string[] = [];
    page.on('worker', (worker) => workers.push(worker.url()));
    const scripts: string[] = [];
    const converter = /\/(?:tolk-abi-[^/]+|@ton-community_tlb-runtime_tolk-abi)\.js(?:\?|$)/;
    const errors: string[] = [];
    page.on('request', (request) => {
        if (request.resourceType() === 'script') scripts.push(request.url());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('./#counter');
    await expect(page.getByRole('spinbutton', { name: 'value', exact: true })).toHaveValue('42');
    expect(scripts.some((url) => /abi-processor|tolk-abi-/.test(url))).toBe(false);
    await expect(page.locator('.app-versions a').filter({ hasText: 'playground' })).toHaveAttribute(
        'href',
        'https://github.com/ilyar/tlb',
    );
    await expect(page.locator('.ilyar-colophon')).toHaveAttribute('href', 'https://github.com/ilyar');
    await expect(page.locator('#tolk-version')).toHaveText(
        JSON.parse(readFileSync(require.resolve('@ton/tolk-js/package.json'), 'utf8')).version,
    );
    await expect(page.locator('#abi-codec-version')).toHaveText(codecVersion);
    await expect(page.locator('#tlbc-version')).toHaveText(tlbcVersion);
    await expect(page.locator('.app-versions a[href^="./tlbc/"]')).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'tlbc', exact: true })).toHaveAttribute('href', './tlbc/');
    await expect(page.getByRole('link', { name: 'TLB Runtime', exact: true })).toHaveAttribute(
        'href',
        'https://github.com/ilyar/tlb-runtime/releases/tag/' + new URL(runtimeArchive).pathname.split('/').at(-2),
    );
    await expect(page.locator('.app-versions a').filter({ hasText: '@ton/tolk-abi-to-typescript' })).toHaveAttribute(
        'href',
        'https://npmjs.com/package/@ton/tolk-abi-to-typescript',
    );
    await expect(page.locator('#runtime-version')).toHaveText(runtimeVersion + '+' + runtimeHash);
    await expect(page.locator('.app-versions a').filter({ hasText: '@ton-community/tlb-runtime' })).toHaveAttribute(
        'href',
        'https://www.npmjs.com/package/@ton-community/tlb-runtime',
    );
    expect(workers.some((url) => url.includes('tolk-worker'))).toBe(false);
    await page.locator('#docs-sample').selectOption({ label: 'Tolk counter' });
    await expect(page.locator('#data')).toContainText('"$": "Counter"');
    await expect(page.getByRole('spinbutton', { name: 'value', exact: true })).toHaveValue('42');
    expect(workers.filter((url) => url.includes('tolk-worker'))).toHaveLength(1);
    expect(scripts.some((url) => /abi-processor/.test(url))).toBe(true);
    expect(scripts.some((url) => converter.test(url))).toBe(false);
    const boc = await page.locator('#boc').inputValue();
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    await page.locator('#data').fill('{"$":"Counter","value":"42"}');
    await expect(page.locator('#data-error')).toBeEmpty();
    await expect(page.locator('#boc')).toHaveValue(boc);
    await page.getByRole('tab', { name: 'TLB', exact: true }).click();
    await expect(page.locator('#schema')).toContainText('Counter');
    expect(scripts.some((url) => converter.test(url))).toBe(true);
    expect(errors).toEqual([]);
});

test('edits non-byte-aligned bits as fixed-width hex in both forms', async ({ page }) => {
    const abi = structuredClone(counterAbi);
    abi.unique_types[13] = { kind: 'bitsN', n: 5 };
    const boc = beginCell().storeUint(3, 5).endCell().toBoc().toString('base64');
    for (const schema of ['_ value:bits5 = Counter;', abi]) {
        await page.goto(shareLink(schema, boc));
        const input = page.locator('#data-form').getByLabel('value', { exact: true });
        await expect(input).toHaveValue('03');
        await input.fill('20');
        await expect(page.locator('#boc')).toHaveValue('');
        await input.fill('1F');
        await expect(page.locator('#boc')).toHaveValue(
            beginCell().storeUint(31, 5).endCell().toBoc().toString('base64'),
        );
        await input.fill('03');
        await expect(page.locator('#boc')).toHaveValue(boc);
    }
});

test('keeps ABI decoding and JSON intact when TL-B export rejects a physical kind field', async ({ page }) => {
    const abi = structuredClone(counterAbi) as typeof aliasAddress;
    abi.unique_types[13] = { kind: 'uintN', n: 64 };
    abi.declarations[0].fields!.push({ name: 'kind', ty_idx: 13 });
    const cell = beginCell().storeUint(9007199254740993n, 64).storeUint(17, 64).endCell();
    const boc = cell.toBoc().toString('base64');
    await page.goto(shareLink(abi, boc));
    const form = page.locator('#data-form');
    await form.getByLabel('value format').selectOption('hex');
    await expect(form.getByLabel('value', { exact: true })).toHaveValue('0020000000000001');
    await form.getByLabel('value', { exact: true }).fill('0020000000000002');
    await expect(page.locator('#boc')).not.toHaveValue(boc);
    await form.getByLabel('value', { exact: true }).fill('0020000000000001');
    await expect(page.locator('#boc')).toHaveValue(boc);
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    await expect(page.locator('#data')).toContainText('9007199254740993');
    const data = await page.locator('#data').innerText();
    expect(JSON.parse(data)).toEqual({ $: 'Counter', value: '9007199254740993', kind: '17' });
    await page.getByRole('tab', { name: 'TLB', exact: true }).click();
    await expect(page.locator('#schema-error')).toContainText('Not supported');
    await expect(page.locator('#schema-error')).toContainText('kind');
    await expect(page.locator('#schema-error')).toHaveClass('field-notice');
    await expect(page.locator('#schema')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#data-error')).toBeEmpty();
    await expect(page.locator('#data')).toHaveText(data, { useInnerText: true });
    await expect(page.locator('#boc')).toHaveValue(boc);
    await page.getByRole('tab', { name: 'Tolk', exact: true }).click();
    await expect(page.locator('#abi')).toContainText('abi_schema_version');
    await page.locator('#data').fill(data + ' ');
    await expect(page.locator('#boc')).toHaveValue(boc);
    await page.locator('#type-panel summary').click();
    await page.locator('#type-format').selectOption('typescript');
    await expect(page.locator('#export-tabs')).toHaveText('TypeScript contract wrapper');
    await expect(page.locator('#type-output')).toContainText('export class Counter');
    await expect(page.locator('#type-output')).toContainText(
        `// generated by @ton/tolk-abi-to-typescript ${codecVersion}`,
    );
    await expect(page.locator('#type-error')).toBeEmpty();
});

for (const present of [false, true]) {
    test(`round-trips compiler AliasAddress in the browser with owner ${present}`, async ({ page }) => {
        const owner = present ? new Address(0, Buffer.alloc(32, 7)) : null;
        const cell = beginCell().storeUint(0x1107, 16).storeAddress(owner).endCell();
        const boc = cell.toBoc().toString('base64');
        await page.goto(shareLink(aliasAddress, boc));
        const form = page.locator('#data-form');
        await expect(form.getByRole('spinbutton', { name: 'x', exact: true })).toHaveValue('7');
        const optional = form.getByLabel('owner type');
        await expect(optional).toHaveValue(present ? '0' : '1');
        await optional.selectOption({ label: 'some' });
        await form.getByLabel('owner', { exact: true }).fill(new Address(0, Buffer.alloc(32, 7)).toString());
        if (!present) await optional.selectOption({ label: 'none' });
        await page.getByRole('tab', { name: 'JSON', exact: true }).click();
        await expect(page.locator('#data')).toContainText('"x": "7"');
        const data = await page.locator('#data').innerText();
        await page.locator('#data').fill(data + ' ');
        await expect(page.locator('#data-error')).toBeEmpty();
        await expect(page.locator('#boc')).toHaveValue(boc);
        await expect(page.locator('#cell-fift')).toContainText(cell.hash().toString('hex'));
    });
}

test('opens a tagged TLB share link in the browser', async ({ page }) => {
    const schema = '_ value:uint8 = Example;';
    await page.goto(shareLink(schema, beginCell().storeUint(42, 8).endCell().toBoc().toString('base64')));
    await expect(page.getByRole('spinbutton', { name: 'value', exact: true })).toHaveValue('42');
    await expect(page.locator('#schema')).toHaveText(schema);
});

test('selects an ABI root before encoding and switches roots using the latest cell', async ({ page }) => {
    const abi = structuredClone(counterAbi) as typeof aliasAddress;
    abi.unique_types.push({ kind: 'StructRef', struct_name: 'Other' });
    abi.declarations.push({ kind: 'struct', name: 'Other', ty_idx: 14, fields: [{ name: 'other', ty_idx: 13 }] });
    abi.incoming_messages = [{ body_ty_idx: 14 }] as typeof abi.incoming_messages;
    await page.goto(shareLink(abi, ''));
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    const root = page.locator('#root-type');
    await expect(root).toBeVisible();
    await root.selectOption({ label: 'Counter' });
    await page.locator('#data').fill('{"$":"Counter","value":"43"}');
    await expect(page.locator('#data-error')).toBeEmpty();
    await expect(page.locator('#boc')).not.toHaveValue('');
    await root.selectOption({ label: 'Other' });
    await expect(page.locator('#data')).toContainText('"other": "43"');
});

test('switches the editor codec with the schema tab while sharing still uses TLB', async ({ page }) => {
    await page.goto('./#tolk-abi-counter');
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    await expect(page.locator('#data')).toContainText('"$": "Counter"');
    const boc = await page.locator('#boc').inputValue();
    await page.getByRole('tab', { name: 'TLB', exact: true }).click();
    await expect(page.locator('#data')).toContainText('"kind": "Counter"');
    await expect(page.locator('#data')).toContainText('"value": 42');
    await page.locator('#data').fill('{"kind":"Counter","value":43}');
    await expect(page.locator('#data-error')).toBeEmpty();
    await expect(page.locator('#boc')).not.toHaveValue(boc);
    await page.getByRole('tab', { name: 'Tolk', exact: true }).click();
    await expect(page.locator('#data')).toContainText('"$": "Counter"');
    await expect(page.locator('#data')).toContainText('"value": "43"');
    await page.locator('#share').click();
    await expect(page).toHaveURL(/#share=/);
    await page.reload();
    await expect(page.locator('#data')).toContainText('"$": "Counter"');
    await expect(page.locator('#data')).toContainText('"value": "43"');
});

test('opens the same isolated Share example as TLB and Tolk ABI', async ({ page }) => {
    await page.goto('./#tlb-share');
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    await expect(page.locator('#data')).toContainText('"kind": "Share"');
    const boc = await page.locator('#boc').inputValue();
    await page.getByRole('tab', { name: 'Tolk', exact: true }).click();
    await expect(page.locator('#abi')).toContainText('contract Share');
    await expect(page.locator('#data')).toContainText('"$": "Share"');
    await expect(page.locator('#data-error')).toBeEmpty();
    const data = await page.locator('#data').innerText();
    await page.locator('#data').fill(data + ' ');
    await expect(page.locator('#data-error')).toBeEmpty();
    await expect
        .poll(async () =>
            Cell.fromBase64(await page.locator('#boc').inputValue())
                .hash()
                .toString('hex'),
        )
        .toBe(Cell.fromBase64(boc).hash().toString('hex'));
    await page.getByRole('tab', { name: 'TLB', exact: true }).click();
    await expect(page.locator('#data')).toContainText('"kind": "Share"');
    await expect
        .poll(async () =>
            Cell.fromBase64(await page.locator('#boc').inputValue())
                .hash()
                .toString('hex'),
        )
        .toBe(Cell.fromBase64(boc).hash().toString('hex'));
    await page.getByRole('tab', { name: 'Tolk', exact: true }).click();
    await expect(page.locator('#data')).toContainText('"$": "Share"');
    await page.locator('#share').click();
    await expect(page).toHaveURL(/#share=/);
    await page.reload();
    await expect(page.locator('#data')).toContainText('"$": "Share"');
    await expect
        .poll(async () =>
            Cell.fromBase64(await page.locator('#boc').inputValue())
                .hash()
                .toString('hex'),
        )
        .toBe(Cell.fromBase64(boc).hash().toString('hex'));
});

test('keeps the documentation link in place while Tolk compiles', async ({ page }) => {
    await page.goto('./#tlb-share');
    const source = page.locator('#sample-source');
    await expect(source).toBeVisible();
    const tolk = page.getByRole('tab', { name: 'Tolk', exact: true });
    const compiling = await tolk.evaluate((tab: HTMLElement) => {
        tab.click();
        return {
            status: document.getElementById('tolk-status')!.textContent,
            top: document.getElementById('sample-source')!.offsetTop,
        };
    });
    expect(compiling.status).toBe('Compiling…');
    await expect(page.locator('#tolk-status')).toBeEmpty();
    expect(await source.evaluate((link: HTMLElement) => link.offsetTop)).toBe(compiling.top);
});

test('selects the Share documentation link by the active schema format', async ({ page }) => {
    await page.goto('./#tlb-share');
    const source = page.locator('#sample-source');
    const tlb = page.getByRole('tab', { name: 'TLB', exact: true });
    const tolk = page.getByRole('tab', { name: 'Tolk', exact: true });
    await expect(source).toHaveAttribute('href', 'https://github.com/ilyar/tlb/blob/main/src/share/tlb/share.ts');
    await expect(source).toHaveText('View the TLB Share implementation on GitHub');
    await expect(source).toBeInViewport();
    const [editor, link, report] = await page
        .locator('#schema-editor, #sample-source, #tlbc-panel')
        .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()));
    expect(link.top).toBeGreaterThanOrEqual(editor.bottom);
    expect(link.bottom).toBeLessThanOrEqual(report.top);
    await tolk.click();
    await expect(page.locator('#abi')).toContainText('contract Share');
    await expect(source).toHaveAttribute('href', 'https://github.com/ilyar/tlb/blob/main/src/share/tolk/share.ts');
    await expect(source).toHaveText('View the Tolk ABI Share implementation on GitHub');
    await expect(source).toBeInViewport();
    expect(await source.evaluate((link) => link.getBoundingClientRect().top)).toBeGreaterThanOrEqual(
        await page.locator('#abi-editor').evaluate((editor) => editor.getBoundingClientRect().bottom),
    );
    await tlb.click();
    await expect(source).toHaveAttribute('href', 'https://github.com/ilyar/tlb/blob/main/src/share/tlb/share.ts');
    await page.locator('#schema').fill('_ value:uint8 = Custom;');
    await expect(source).toBeHidden();
    await tolk.click();
    await expect(source).toBeHidden();
    await page.locator('#docs-sample').selectOption({ label: 'Maybe' });
    await expect(source).toHaveAttribute('href', /simple-examples#maybe$/);
});

test('opens the default Counter in Tolk ABI without a conversion warning', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('spinbutton', { name: 'value', exact: true })).toHaveValue('42');
    const boc = await page.locator('#boc').inputValue();
    await page.getByRole('tab', { name: 'Tolk', exact: true }).click();
    await expect(page.getByRole('spinbutton', { name: 'value', exact: true })).toHaveValue('42');
    await expect(page.locator('#abi-error')).toBeEmpty();
    await expect(page.locator('#abi')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#boc')).toHaveValue(boc);
    await page.getByRole('spinbutton', { name: 'value', exact: true }).fill('43');
    await expect(page.locator('#data-error')).toBeEmpty();
    await page.getByRole('tab', { name: 'TLB', exact: true }).click();
    await expect(page.getByRole('spinbutton', { name: 'value', exact: true })).toHaveValue('43');
});

test('shows unsupported conversion as a neutral notice and keeps syntax errors distinct', async ({ page }) => {
    await page.goto('./#message');
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    const boc = await page.locator('#boc').inputValue();
    const data = await page.locator('#data').innerText();
    await page.getByRole('tab', { name: 'Tolk', exact: true }).click();
    const notice = page.locator('#abi-error');
    await expect(notice).toContainText('Not supported');
    await expect(notice).toHaveClass('field-notice');
    await expect(page.locator('#abi')).not.toHaveAttribute('aria-invalid', 'true');
    expect(await notice.evaluate((element) => getComputedStyle(element).color)).not.toBe(
        await page.locator('#data-error').evaluate((element) => getComputedStyle(element).color),
    );
    await expect(page.locator('#data')).toHaveText(data, { useInnerText: true });
    await expect(page.locator('#boc')).toHaveValue(boc);
    await page.locator('#data').fill(data + ' ');
    await expect(page.locator('#boc')).toHaveValue(boc);
    await page.getByRole('tab', { name: 'TLB', exact: true }).click();
    await expect(page.locator('#data')).toHaveText(data, { useInnerText: true });
    await expect(page.locator('#schema-error')).toBeEmpty();
    await page.getByRole('tab', { name: 'Tolk', exact: true }).click();
    await page.locator('#abi').fill('{');
    await expect(notice).toHaveClass('field-error');
    await expect(page.locator('#abi')).toHaveAttribute('aria-invalid', 'true');
});

test('folds only unique_types on ABI load and preserves the full document when copying', async ({ page }) => {
    const cell = beginCell().storeUint(42, 8).endCell();
    await page.goto(shareLink(counterAbi, cell.toBoc().toString('base64')));
    const editor = page.locator('#abi');
    const folded = editor.locator('.cm-foldPlaceholder');
    await expect(folded).toHaveCount(1);
    await expect(
        editor.locator('.cm-line').filter({ hasText: '"unique_types"' }).locator('.cm-foldPlaceholder'),
    ).toHaveCount(1);
    await expect(editor).toContainText('"declarations"');
    const boc = await page.locator('#boc').inputValue();
    await page.evaluate(() =>
        Object.defineProperty(navigator, 'clipboard', {
            value: {
                writeText: async (text: string) => {
                    document.body.dataset.copied = text;
                },
            },
        }),
    );
    await page.locator('#copy-schema').click();
    const expected = counterAbi;
    expect(JSON.parse((await page.locator('body').getAttribute('data-copied'))!)).toEqual(expected);
    await folded.click();
    await expect(folded).toHaveCount(0);
    await page.getByRole('tab', { name: 'TLB', exact: true }).click();
    await page.getByRole('tab', { name: 'Tolk', exact: true }).click();
    await expect(folded).toHaveCount(0);
    await expect(page.locator('#boc')).toHaveValue(boc);
    await page.locator('#share').click();
    await expect(page).toHaveURL(/#share=/);
    await page.reload();
    await expect(editor.locator('.cm-foldPlaceholder')).toHaveCount(1);
    await expect(page.locator('#boc')).toHaveValue(boc);
});

for (const format of ['TLB', 'Tolk']) {
    test(`shows typed Share fields and preserves discriminators in ${format} forms`, async ({ page }) => {
        await page.goto('./#tlb-share');
        if (format === 'Tolk') await page.getByRole('tab', { name: format, exact: true }).click();
        const form = page.locator('#data-form');
        await expect(form.locator(':scope > fieldset > legend')).toHaveText('Share');
        await expect(form.getByRole('group', { name: 'schema: Schema', exact: true })).toBeVisible();
        await expect(form.getByRole('group', { name: 'payload: Payload', exact: true })).toBeVisible();
        const abi = format === 'Tolk';
        await form.getByLabel('schema type').selectOption({ label: 'abi' });
        await form
            .getByRole('group', { name: 'schema: Schema', exact: true })
            .getByLabel('data', { exact: true })
            .fill('{}');
        await form.getByLabel('payload type').selectOption({ label: 'boc' });
        await expect(page.locator('#data-error')).toBeEmpty();
        await expect(form.getByRole('button', { name: 'Add value' })).toHaveCount(0);
        await expect(
            form.getByRole('group', { name: 'payload: Payload', exact: true }).getByLabel('data', { exact: true }),
        ).not.toHaveValue('');
        await form.getByLabel('value type').selectOption({ label: 'hex' });
        await form
            .getByRole('group', { name: 'payload: Payload', exact: true })
            .getByLabel('data', { exact: true })
            .fill('unfinished');
        await expect(page.locator('#data-error')).toBeEmpty();
        await expect(page.locator('#boc')).not.toHaveValue('');
        await page.getByRole('tab', { name: 'JSON', exact: true }).click();
        const value = JSON.parse(await page.locator('#data').innerText());
        const key = abi ? '$' : 'kind';
        expect(value[key]).toBe('Share');
        expect(value.schema[key]).toBe('Schema_abi');
        expect(value.payload.value[key]).toBe('Boc_hex');
    });
}

test('compiles local Tolk, exports the ABI and clears stale output on errors', async ({ page }) => {
    await page.goto('./#counter');
    await page.getByRole('tab', { name: 'Tolk', exact: true }).click();
    await expect(page.locator('#abi')).toContainText('struct Counter');
    await page.locator('#type-panel summary').click();
    await page.locator('#type-format').selectOption('abi');
    const output = page.locator('#type-output');
    await expect(output).toContainText('"compiler_name": "tolk"');
    const original = await page.locator('#boc').inputValue();
    const source = readFileSync(new URL('../data/counter.tolk', import.meta.url), 'utf8')
        .replaceAll('Counter', 'Count')
        .replace('value:', 'count:');
    await page.locator('#abi').fill(source);
    await expect(output).toContainText('"contract_name": "Count"');
    await expect(page.getByRole('spinbutton', { name: 'count', exact: true })).toHaveValue('42');
    await page.locator('#abi').fill('struct Broken {');
    await expect(page.locator('#abi-error')).toContainText('schema.tolk');
    await expect(output).toBeEmpty();
    await expect(page.locator('#copy-types')).toBeDisabled();
    await expect(page.locator('#boc')).toHaveValue(original);
    await page.locator('#abi').fill(source);
    await expect(output).toContainText('"contract_name": "Count"');
    await page.locator('#type-format').selectOption('tlb');
    await expect(output).toContainText('count:uint8 = Count;');
    await expect(page.locator('#abi-error')).toBeEmpty();
});
