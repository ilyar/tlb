import { randomBytes } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

import { Cell } from '@ton/core';
import { test, expect, type Page } from '@playwright/test';

import { MainPage, testData } from './app';
import catalog from '../data/samples.json' with { type: 'json' };
const counterSource = readFileSync(new URL('../data/counter.tolk', import.meta.url), 'utf8');

async function openBoc(page: Page, schema: string, boc: string) {
    await page.goto('./');
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    await expect(page.locator('#data')).toContainText('Counter');
    await page.locator('#schema').fill(schema);
    await page.locator('#boc').fill(boc);
}

test('initializes the playground without browser errors and lays out all three panels', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.goto('./#counter');
    await expect(page.getByRole('spinbutton', { name: 'value', exact: true })).toHaveValue('42');
    await expect(page.locator('#schema-tabs [role=tab]')).toHaveCount(2);
    await expect(page.locator('.cm-editor')).toHaveCount(3);
    const panels = page.locator('.fields-container > .field-group');
    const positions = () =>
        panels.evaluateAll((items) =>
            items.map((item) => {
                const { left, top, right, bottom } = item.getBoundingClientRect();
                return { left, top, right, bottom };
            }),
        );
    const [schema, boc, data] = await positions();
    expect([boc.top, data.top]).toEqual([schema.top, schema.top]);
    expect(schema.right).toBeLessThanOrEqual(boc.left);
    expect(boc.right).toBeLessThanOrEqual(data.left);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
        .poll(async () => {
            const [schema, boc, data] = await positions();
            return schema.bottom <= boc.top && boc.bottom <= data.top;
        })
        .toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(errors).toEqual([]);
});

test('keeps the sample picker readable on narrow screens', async ({ page }) => {
    await page.goto('./#counter');
    const picker = page.getByRole('combobox', { name: 'Sample schemas' });
    await expect(picker.locator('option:checked')).toHaveText('Counter');
    for (const width of [320, 390, 841, 1024]) {
        await page.setViewportSize({ width, height: 800 });
        await expect
            .poll(() => picker.evaluate((element) => element.getBoundingClientRect().width))
            .toBeGreaterThan(150);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await picker.selectOption({ label: 'TLB Share' });
    await expect(page).toHaveURL(/#tlb-share$/);
});

test.describe('UI Functionality E2E Tests', () => {
    let mainPage: MainPage;

    test.beforeEach(async ({ page }) => {
        mainPage = new MainPage(page);
        await mainPage.goto();
    });

    test('opens documentation samples with their schema, source and BoC', async ({ page }) => {
        const picker = page.getByRole('combobox', { name: 'Sample schemas' });
        const source = page.locator('#sample-source');
        await expect(picker.locator('option:checked')).toHaveText('Counter');
        await picker.selectOption({ label: 'Message' });
        await expect(mainPage.schemaField).toHaveText(
            'message#_ len:(## 7) { len <= 127 } text:(bits (len * 8)) = Message;',
        );
        await page.locator('#schema-tabs').getByText('Tolk').click();
        await expect(page.locator('#abi-error')).toContainText('Paste Tolk source or ABI JSON');
        await expect(source).toBeHidden();
        await picker.selectOption({ label: 'Either' });
        await expect(mainPage.schemaField).toContainText('Either');
        await page.locator('#schema-tabs').getByText('TLB', { exact: true }).click();
        await picker.selectOption({ label: 'Maybe' });
        await expect(mainPage.schemaField).toHaveText(/nothing\$0/);
        await expect(mainPage.bocField).not.toHaveValue('');
        await expect(mainPage.dataField).toHaveText(/Maybe_just/);
        await expect(source).toHaveAccessibleName('Open Maybe in TON Docs');
        await expect(source).toHaveAttribute('href', /simple-examples#maybe$/);
        await picker.selectOption({ label: 'VmTuple' });
        await expect(mainPage.dataField).toHaveText(/VmStackValue_vm_stk_tuple/);
        await expect(source).toHaveAccessibleName('Open VmTuple in TON Docs');
        await expect(source).toHaveAttribute('href', /#vmtuple$/);
        await mainPage.schemaField.fill('_ x:# = Custom;');
        await expect(picker).toHaveValue('');
        await expect(source).toBeHidden();
    });

    test('decodes a shared BoC by its tag when a tagless fallback also matches', async ({ page }) => {
        await openBoc(
            page,
            'tagged_off$0 = Tagged;\n_ value:uint1 = Fallback;\ntagged_on$1 = Tagged;',
            'te6cckEBAQEAAwAAAcCO6ba2',
        );
        await page.locator('#share').click();
        await expect(page).toHaveURL(/#share=/);
        await page.reload();
        await expect(mainPage.dataField).toHaveText(/"kind": "Tagged_tagged_on"/);
        await expect(page.locator('#root-type option:checked')).toHaveText('Tagged');
    });

    test('opens the last declared type and offers other matching roots', async ({ page }) => {
        const root = page.locator('#root-type');
        await expect(root).toBeHidden();
        await mainPage.bocField.fill('');
        await mainPage.schemaField.fill('_ x:uint16 = Short; _ x:uint32 = A; _ y:uint32 = B;');
        await expect(root).toBeHidden();
        await mainPage.dataField.fill('{"kind":"A","x":42}');
        await expect(root).toBeHidden();
        const boc = await mainPage.bocField.inputValue();
        await mainPage.bocField.fill('');
        await mainPage.bocField.fill(boc);
        await expect(root.locator('option')).toHaveText(['A', 'B']);
        await expect(mainPage.dataField).toHaveText(/"kind": "B"/);
        await root.selectOption({ label: 'A' });
        await expect(mainPage.dataField).toHaveText(/"kind": "A"/);
        await mainPage.dataField.fill('{"kind":"A","x":43}');
        await expect(root).toBeHidden();
        await mainPage.dataField.fill('{"x":43}');
        await expect(page.locator('#data-error')).toContainText('kind');
        await mainPage.bocField.fill('');
        await mainPage.schemaField.fill('_ x:uint16 = Short; _ y:uint32 = B;');
        await mainPage.bocField.fill(boc);
        await expect(root).toBeHidden();
        await expect(mainPage.dataField).toHaveText(/"kind": "B"/);
    });

    test('should display validation errors', async () => {
        await mainPage.enterInvalidSchema(testData.schemas.invalid);
        await mainPage.waitForValidation(testData.timeouts.short);

        await expect(mainPage.schemaField).toBeVisible();
        await expect(mainPage.bocField).toBeVisible();
        await expect(mainPage.dataField).toBeVisible();

        const schemaValue = await mainPage.getSchemaValue();
        expect(schemaValue).toBe(testData.schemas.invalid);
    });

    test('should hide errors after fixing', async () => {
        await mainPage.enterInvalidSchema(testData.schemas.invalid);
        await mainPage.waitForValidation(testData.timeouts.short);

        await mainPage.enterValidSchema(testData.schemas.valid);
        await mainPage.waitForValidation(testData.timeouts.short);

        await expect(mainPage.bocField).toBeVisible();
        await expect(mainPage.dataField).toBeVisible();
    });

    test('should synchronize input fields', async () => {
        await mainPage.ensureSchemaIsSet();
        const schemaValue = await mainPage.getSchemaValue();
        expect(schemaValue).toContain('message#_');

        await mainPage.fillData(testData.data.valid);
        await mainPage.waitForSynchronization(testData.timeouts.long);

        const updatedData = await mainPage.getDataValue();
        expect(updatedData).toBe(testData.data.valid);

        await mainPage.fillBoc(testData.boc.valid);
        await mainPage.waitForSynchronization(testData.timeouts.long);

        const updatedBoc = await mainPage.getBocValue();
        expect(updatedBoc).toBe(testData.boc.valid);

        await expect(mainPage.schemaField).toBeVisible();
    });

    test('should handle empty fields', async () => {
        await mainPage.clearAllFields();
        await mainPage.waitForFieldsUpdate(testData.timeouts.short);

        const schemaValue = await mainPage.getSchemaValue();
        const bocValue = await mainPage.getBocValue();
        const dataValue = await mainPage.getDataValue();

        expect(schemaValue).toBe('');
        expect(bocValue).toBe('');
        expect(dataValue).toBe('');

        await expect(mainPage.schemaField).toBeVisible();
    });

    test('should handle very long text in fields', async () => {
        await mainPage.fillData(testData.data.long);
        await mainPage.waitForFieldsUpdate(testData.timeouts.medium);

        const dataValue = await mainPage.getDataValue();
        expect(dataValue).toBe(testData.data.long);

        await expect(mainPage.schemaField).toBeVisible();
    });

    test('should handle copy and paste', async () => {
        await mainPage.fillData(testData.data.valid);

        await mainPage.copyAndPasteData('data', 'schema');

        const schemaValue = await mainPage.getSchemaValue();
        expect(schemaValue).toContain(testData.data.valid);
    });

    test('should handle operation cancellation', async () => {
        await mainPage.fillData(testData.data.valid);
        await mainPage.waitForFieldsUpdate(testData.timeouts.medium);

        const initialData = await mainPage.getDataValue();
        expect(initialData).toBe(testData.data.valid);

        await mainPage.fillData('{"new": "data"}');

        const newData = await mainPage.getDataValue();
        expect(newData).toBe('{"new": "data"}');

        await expect(mainPage.schemaField).toBeVisible();
        await expect(mainPage.bocField).toBeVisible();
    });

    test('should handle window size changes', async () => {
        await mainPage.setViewportSize(testData.viewport.small.width, testData.viewport.small.height);

        await expect(mainPage.schemaField).toBeVisible();
        await expect(mainPage.bocField).toBeVisible();
        await expect(mainPage.dataField).toBeVisible();

        await mainPage.setViewportSize(testData.viewport.large.width, testData.viewport.large.height);

        await expect(mainPage.schemaField).toBeVisible();
        await expect(mainPage.bocField).toBeVisible();
        await expect(mainPage.dataField).toBeVisible();
    });

    test('should handle rapid input changes', async () => {
        await mainPage.fillSchema(testData.schemas.simple);
        await mainPage.fillSchema(testData.schemas.valid);
        await mainPage.fillSchema(testData.schemas.simple);
        await mainPage.waitForFieldsUpdate(testData.timeouts.short);

        await expect(mainPage.schemaField).toBeVisible();
        await expect(mainPage.bocField).toBeVisible();
        await expect(mainPage.dataField).toBeVisible();
    });

    test('should handle field focus and blur', async () => {
        await mainPage.schemaField.focus();
        await mainPage.waitForFieldsUpdate(testData.timeouts.short);

        await mainPage.bocField.focus();
        await mainPage.waitForFieldsUpdate(testData.timeouts.short);

        await mainPage.dataField.focus();
        await mainPage.waitForFieldsUpdate(testData.timeouts.short);

        await expect(mainPage.schemaField).toBeVisible();
        await expect(mainPage.bocField).toBeVisible();
        await expect(mainPage.dataField).toBeVisible();
    });
});

test('restores linked samples and navigates their history', async ({ page }) => {
    await page.goto('./#dns');
    const selected = page.locator('#docs-sample option:checked');
    await expect(selected).toHaveText('DNS record set');
    await page.locator('#docs-sample').selectOption({ label: 'Maybe' });
    await expect(page).toHaveURL(/#maybe$/);
    await page.goBack();
    await expect(selected).toHaveText('DNS record set');
    await page.goForward();
    await expect(page.locator('#data')).toHaveText(/Maybe_just/);
});

test('opens a shared BoC with the default root after an explicit local selection', async ({ page }) => {
    const schema = '_ x:uint1 = First; _ y:uint1 = Second;';
    const boc = 'te6cckEBAQEAAwAAAcCO6ba2';
    await openBoc(page, schema, boc);
    await page.locator('#root-type').selectOption({ label: 'First' });
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    await page.locator('#share').click();
    const field = page.getByRole('textbox', { name: 'Link to copy' });
    await expect(field).toBeVisible();
    const link = await field.inputValue();
    expect(new URL(link).hash).toMatch(/^#share=(?:deflate\.)?[A-Za-z0-9_-]+$/);
    expect(page.url()).toBe(link);
    await page.reload();
    await expect(page.locator('#schema')).toHaveText(schema);
    await expect(page.locator('#boc')).toHaveValue(boc);
    await expect(page.locator('#root-type option:checked')).toHaveText('Second');
    await expect(page.locator('#data')).toHaveText(/"kind": "Second"/);
});

test('opens both TEP-911 message bodies in TLB and Tolk', async ({ page }) => {
    for (const [id, hash] of [
        ['tep-911', '14580f60e8ac59aa781df507237f422cdef57c9c3d083eaa0b1bfa31d65fbf6e'],
        ['tep-911-bip39', 'e2182ab64636d6663b97883ea52934e91717aa9a6b5e4b0173ed373d872e738d'],
    ]) {
        await page.goto('./#' + id);
        await expect(page.locator('#cell-fift')).toContainText(hash);
        await expect(page.locator('#tlbc-output')).toContainText('type size =859+1R');
        await expect(page.locator('#data')).toContainText('InternalMsgBody');
        const form = page.locator('#data-form');
        const network = form.getByRole('spinbutton', { name: 'network_global_id' });
        const wallet = form.getByLabel('wallet', { exact: true });
        const hashes = form.getByLabel('public_key_hash', { exact: true });
        await expect(network).toHaveValue('-239');
        await expect(hashes).toHaveCount(2);
        const friendly = await wallet.inputValue();
        const ml = await hashes.first().inputValue();
        const slh = await hashes.last().inputValue();
        expect(ml).toMatch(/^[a-f0-9]{128}$/i);
        expect(slh).toMatch(/^[a-f0-9]{128}$/i);
        if (id === 'tep-911') await expect(page.locator('#data')).toContainText(/00342a64/i);
        await page.getByRole('tab', { name: 'Tolk', exact: true }).click();
        await expect(page.locator('#data')).toContainText('ReserveKeys');
        await expect(form.locator('[placeholder="JSON"]')).toHaveCount(0);
        await expect(network).toHaveValue('-239');
        await expect(hashes.first()).toHaveValue(ml);
        await expect(hashes.last()).toHaveValue(slh);
        await expect(wallet).toHaveValue(friendly);
        await form.getByLabel('wallet format').selectOption('raw');
        await expect(wallet).toHaveValue(/^0:[0-9a-f]{64}$/);
        await form.getByLabel('wallet format').selectOption('friendly');
        await expect(wallet).toHaveValue(friendly);
        await expect(page.locator('#sample-source')).toHaveAttribute(
            'href',
            /0911-post-quantum-backup-commitments.md$/,
        );
        await hashes.last().fill(slh.slice(2));
        await expect(page.locator('#boc')).toHaveValue('');
        await hashes.last().fill('00'.repeat(64));
        await expect(page.locator('#boc')).not.toHaveValue('');
        await expect(page.locator('#cell-fift')).not.toContainText(hash);
        await hashes.last().fill(slh);
        await expect(page.locator('#cell-fift')).toContainText(hash);
        await expect(page.locator('#data-error')).toBeEmpty();
    }
});

test('reads a share envelope pasted into BoC using the documented schema', async ({ page }) => {
    await openBoc(page, '_ x:uint1 = T;', 'te6cckEBAQEAAwAAAcCO6ba2');
    await page.locator('#share').click();
    await expect(page).toHaveURL(/#share=[A-Za-z0-9_-]+$/);
    const payload = new URL(page.url()).hash.slice('#share='.length);
    const picker = page.getByRole('combobox', { name: 'Sample schemas' });
    await expect(picker.locator('optgroup[label="Usecase"] option')).toHaveText([
        'ML-DSA-44 · SnakeBytes',
        'ML-DSA-44 · SnakeData',
        'ML-DSA-44 · ByteChain',
        'TEP-911 · Native TON',
        'TEP-911 · BIP-39',
        'TLB Share',
        'Time for meet',
        'Inline SnakeString',
        'Referenced SnakeString',
        'Tolk counter',
    ]);
    await picker.selectOption({ label: 'TLB Share' });
    await expect(page).toHaveURL(/#tlb-share$/);
    await expect(page.locator('#data')).toContainText('"kind": "Share"');
    await expect(page.locator('#sample-source')).toHaveAttribute(
        'href',
        'https://github.com/ilyar/tlb/blob/main/src/share/tlb/share.ts',
    );
    await page.locator('#boc').fill(payload);
    const selector = page.locator('#root-type');
    if (await selector.isVisible()) await selector.selectOption({ label: 'Share' });
    await expect(page.locator('#data')).toContainText('"kind": "Share"');
    await expect(page.locator('#boc-error')).toBeEmpty();
});

test('warns about long share links and preserves raw BoC input', async ({ page }) => {
    await page.goto('./');
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    const raw = 'unfinished ' + randomBytes(4096).toString('base64');
    await page.locator('#boc').fill(raw);
    await page.locator('#share').click();
    await expect(page.locator('#share-status')).toContainText('4,000');
    await expect(page.getByRole('textbox', { name: 'Link to copy' })).toBeVisible();
    await page.reload();
    await expect(page.locator('#boc')).toHaveValue(raw);
});

test('centers the footer signature on mobile and desktop', async ({ page }) => {
    await page.goto('./');
    for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        const signature = await page.locator('.ilyar-signature').boundingBox();
        expect(Math.abs(signature!.x + signature!.width / 2 - width / 2)).toBeLessThan(1);
    }
});

test('opens the DNS ADNL address as hex and encodes it back into the sample BoC', async ({ page }) => {
    await page.goto('./#dns-adnl-address');
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    await expect(page.locator('#boc')).toHaveValue(/.+/);
    const boc = await page.locator('#boc').inputValue();
    const editor = page.locator('#data');
    const record = JSON.parse(await editor.innerText());
    expect(record.adnl_addr).toEqual({ $bits: '7B'.padStart(64, '0') });
    await editor.fill(JSON.stringify(record));
    await expect(page.locator('#boc')).toHaveValue(boc);
});

test('shows the entire integer range error and clears it after correction', async ({ page }) => {
    await openBoc(page, 'long#800000000000001 x:uint7 = Long;', 'te6cckEBAQEACwAAEYAAAAAAAAAQcJqaShY=');
    const editor = page.locator('#data');
    const error = page.locator('#data-error');
    await editor.fill('{"kind":"Long","x":128}');
    for (const width of [320, 800, 1440]) {
        await page.setViewportSize({ width, height: 640 });
        await error.scrollIntoViewIfNeeded();
        await expect(error).toBeInViewport();
        await expect(editor).toHaveAccessibleDescription('Value 128 is outside the uint7 range of 0 to 127');
        expect(await error.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight)).toBe(
            true,
        );
    }
    await editor.fill('{"kind":"Long","x":127}');
    await expect(error).toBeEmpty();
    await expect(editor).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#boc')).not.toHaveValue('');
});

test('attributes conversion errors to the input and clears them after correction', async ({ page }) => {
    await page.goto('./#tlb-share');
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    const schema = page.locator('#schema');
    const data = page.locator('#data');
    const boc = page.locator('#boc');
    await expect(data).toContainText('Payload_data');
    await schema.fill('foo = Foo;');
    await expect(page.locator('#data-error')).not.toBeEmpty();
    await expect(page.locator('#schema-error')).toBeEmpty();
    await data.fill('{"kind":"Foo"}');
    await expect(page.locator('#boc-error')).toBeEmpty();

    await schema.fill('a x:int8 = A; foo a:^A = Foo;');
    await expect(page.locator('#data-error')).toContainText('Missing required field a');
    await expect(schema).not.toHaveAttribute('aria-invalid', 'true');
    await data.fill('{"kind":"Foo","a":{"kind":"A","x":1}}');
    await expect(page.locator('#data-error')).toBeEmpty();
    await expect(data).not.toHaveAttribute('aria-invalid', 'true');
    await expect(boc).not.toHaveValue('');

    await schema.fill('broken schema');
    await data.fill('{"kind":"Foo"}');
    await expect(page.locator('#schema-error')).not.toBeEmpty();
    await schema.fill('foo = Foo;');
    await expect(page.locator('#schema-error')).toBeEmpty();
    await expect(boc).not.toHaveValue('');
});

test('keeps export and schema tabs in sync with the editor theme', async ({ page }) => {
    await page.goto('./#counter');
    await page.locator('#type-panel > summary').click();
    const output = page.locator('#type-output');
    await expect(output.locator('.hljs-attr').first()).toBeVisible();
    const backgrounds = [];
    for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        const background = await page.locator('#boc').evaluate((el) => getComputedStyle(el).backgroundColor);
        backgrounds.push(background);
        await expect(output).toHaveCSS('background-color', background);
        await expect(page.locator('#export-tabs [aria-selected=true]')).toHaveCSS('background-color', background);
        await expect(page.locator('#schema-tabs [aria-selected=true]')).toHaveCSS('background-color', background);
        await expect(output).toHaveCSS(
            'color',
            await page.locator('body').evaluate((el) => getComputedStyle(el).color),
        );
    }
    expect(backgrounds[0]).not.toBe(backgrounds[1]);
});

test('switches the disclosure icon when exporting types', async ({ page }) => {
    await page.goto('./#counter');
    const summary = page.locator('#type-panel > summary');
    const closed = summary.locator('.when-closed');
    const open = summary.locator('.when-open');
    await expect(summary).toHaveCSS('list-style-type', 'none');
    await expect(closed).toBeVisible();
    await expect(open).toBeHidden();
    const icon = summary.locator('svg');
    const collapsedIcon = await icon.screenshot();
    await summary.press('Enter');
    await expect(open).toBeVisible();
    await expect(closed).toBeHidden();
    expect(await icon.screenshot()).not.toEqual(collapsedIcon);
    await summary.click();
    await expect(closed).toBeVisible();
    await expect(open).toBeHidden();
});

test('links TLB and JSON colors and inspects independent BoC structure', async ({ page }) => {
    await page.goto('./#dns');
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    await expect(page.locator('#schema .tok-tag').first()).toBeVisible();
    await expect(page.locator('#data .json-kind').first()).toHaveText('"DNSRecordSet"');
    const report = page.locator('#cell-fift');
    await expect(report).toContainText('3 cells · root: 1 bit · 1 ref');
    await expect(report).toContainText('9f6c7a4f11d61a0518b28320dfadeaca270c5381aa3388232bc014286a900e58');
    const original = await report.textContent();
    await page.locator('#schema').fill('broken schema');
    await expect(page.locator('#schema-error')).not.toBeEmpty();
    await expect(report).toHaveText(original!);
    await page.locator('#boc').fill('bad BoC');
    await expect(page.locator('#cell-inspector')).toBeHidden();
});

test('keeps panel icons centered and separates the schema title from its controls', async ({ page }) => {
    await page.goto('./#tlb-share');
    for (const width of [1886, 1280, 1200, 1101, 375]) {
        await page.setViewportSize({ width, height: 900 });
        const title = (await page.locator('#schema-label').boundingBox())!;
        const tabs = (await page.locator('#schema-tabs').boundingBox())!;
        expect(tabs.y >= title.y + title.height || tabs.x >= title.x + title.width + 10).toBe(true);
        const picker = (await page.locator('#docs-sample').boundingBox())!;
        const share = (await page.locator('#share-schema').boundingBox())!;
        expect(picker.y >= share.y + share.height || picker.x + picker.width <= share.x).toBe(true);
        if (width > 1100) {
            const editors = await page
                .locator('#schema-editor, #boc, #data-form')
                .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
            expect(new Set(editors).size).toBe(1);
        }
        for (const selector of ['#schema-label', '#fift-title', '#type-panel > summary']) {
            const heading = page.locator(selector);
            const box = (await heading.boundingBox())!;
            const icon = (await heading.locator('.format-icon').boundingBox())!;
            expect(Math.abs(icon.y + icon.height / 2 - box.y - box.height / 2)).toBeLessThanOrEqual(1);
        }
    }
});

test('swaps columns by dragging or using Alt and the arrow keys', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./#counter');
    const value = page.getByRole('spinbutton', { name: 'value', exact: true });
    await value.fill('17');
    const schema = page.locator('#schema-label');
    const data = page.locator('#data-column');
    const order = () => page.locator('.column-toggle').allTextContents();
    const width = (await data.boundingBox())!.width;
    await schema.dragTo(data);
    expect(await order()).toEqual(['Data', 'BoC', 'Schema']);
    await expect(schema).toHaveAttribute('aria-expanded', 'true');
    expect((await data.boundingBox())!.width).toBeCloseTo(width, 0);
    await page.getByRole('separator', { name: 'Resize Data column' }).press('ArrowRight');
    expect((await data.boundingBox())!.width).toBeGreaterThan(width);
    await schema.click();
    await schema.press('Alt+ArrowLeft');
    expect(await order()).toEqual(['Data', 'Schema', 'BoC']);
    await expect(schema).toHaveAttribute('aria-expanded', 'false');
    await schema.press('Enter');
    await expect(page.locator('#schema')).toBeVisible();
    await expect(value).toHaveValue('17');
    await page.setViewportSize({ width: 375, height: 800 });
    await schema.press('Alt+ArrowUp');
    expect(await order()).toEqual(['Schema', 'Data', 'BoC']);
});

test('collapses columns and restores their widths and editor state', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./#counter');
    const schema = page.locator('#schema-column');
    const boc = page.locator('#boc-column');
    const data = page.locator('#data-column');
    const value = page.getByRole('spinbutton', { name: 'value', exact: true });
    await value.fill('17');
    await page.getByRole('separator').first().press('ArrowRight');
    const widths = () => page.locator('.field-group').evaluateAll((items) => items.map((el) => el.clientWidth));
    const initial = await widths();
    for (const column of [schema, boc, data]) {
        const toggle = column.locator('.column-toggle');
        await toggle.locator('.format-icon').click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(column).toHaveCSS('width', '44px');
        await expect(toggle.locator('span')).toHaveCSS('writing-mode', 'vertical-rl');
        await toggle.press('Enter');
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        expect(await widths()).toEqual(initial);
    }
    await page.locator('#boc-label').click();
    const before = await widths();
    await page.getByRole('separator').press('ArrowRight');
    expect((await widths())[0]).toBeGreaterThan(before[0]);
    await page.locator('#schema-label').click();
    await expect(page.locator('#data-label')).toBeDisabled();
    await expect(value).toHaveValue('17');
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(page.locator('#boc')).toBeHidden();
    await page.locator('#boc-label').click();
    await expect(page.locator('#boc')).toBeVisible();
    await expect(page.locator('#boc')).not.toHaveValue('');
});

test('resizes adjacent columns and lets the full Fift listing flow on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 800 });
    await page.goto('./#dns');
    const boc = page.locator('.boc-field');
    const width = async () => (await boc.boundingBox())!.width;
    const initial = await width();
    const [left, right] = await page.getByRole('separator').all();
    await left.press('ArrowLeft');
    expect(await width()).toBeGreaterThan(initial);
    const box = (await right.boundingBox())!;
    const start = box.x + box.width / 2;
    await page.mouse.move(start, box.y + 24);
    await page.mouse.down();
    await page.mouse.move(start + 60, box.y + 24);
    await page.mouse.up();
    expect(await width()).toBeGreaterThan(initial + 60);
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(left).toBeHidden();
    const report = page.locator('#cell-fift');
    await expect(report).toBeVisible();
    expect(await report.evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(
        true,
    );
});

test('preserves in-progress JSON, cursor position, folding and mobile editor input', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await page.goto('./#dns-adnl-address');
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    await expect(page.locator('#boc')).toHaveValue(/.+/);
    await expect(page.locator('#data .json-bits')).toHaveText(/007B"/);
    await page.locator('#data-editor .cm-foldGutter .cm-gutterElement').filter({ hasText: '⌄' }).first().click();
    await expect(page.locator('#data-editor .cm-foldPlaceholder')).toBeVisible();
    await page.locator('#data-editor .cm-foldPlaceholder').click();
    const data = page.getByRole('textbox', { name: 'Data', exact: true });
    await data.fill('{"kind":"');
    await data.press('End');
    await page.keyboard.insertText('Long');
    await expect(data).toHaveText('{"kind":"Long');
    await openBoc(page, 'long#800000000000001 x:uint7 = Long;', 'te6cckEBAQEACwAAEYAAAAAAAAAQcJqaShY=');
    await data.fill('{"kind":"Long","x":3}');
    await data.press('End');
    await data.press('ArrowLeft');
    await page.keyboard.insertText('4');
    await expect(data).toHaveText('{"kind":"Long","x":34}');
    await page.keyboard.insertText(' ');
    await expect(data).toHaveText('{"kind":"Long","x":34 }');
    await expect(page.locator('#data-error')).toBeEmpty();
});

test('inspects shared references and BoCs with multiple roots', async ({ page }) => {
    await page.goto('./');
    const boc = page.locator('#boc');
    await boc.fill('b5ee9c7241010201000700020001010001f8f126ff3a');
    const report = page.locator('#cell-fift');
    await expect(report).toContainText('2 cells · root: 0 bits · 2 refs');
    await expect(report).toContainText('dup constant cell-1 ref,');
    await expect(report).toContainText('cell-1 ref,\nb>');
    await boc.fill('b5ee9c7201010202000600010002aa0002bb');
    await expect(page.locator('#data-error')).toContainText('single root');
    await page.locator('#schema').fill('');
    await expect(report).toContainText('// 2 cells · 2 roots');
    await expect(report).toContainText('<b x{BB} s,');
});

test('Share uses BoC for valid Data and preserves unfinished Data', async ({ page }) => {
    await page.goto('./');
    const editor = page.locator('#data');
    await page.locator('#schema').fill('_ x:uint8 = Example;');
    for (const data of ['{"kind":"Example","x":42}', '{"kind":']) {
        await page.getByRole('tab', { name: 'JSON', exact: true }).click();
        await editor.fill(data);
        const boc = await page.locator('#boc').inputValue();
        expect(Boolean(boc)).toBe(data.endsWith('}'));
        await page.locator('#share-data').click();
        await expect(page).toHaveURL(/#share=/);
        await page.reload();
        if (data.endsWith('}')) await expect(editor).toHaveText(/"x": 42/);
        else await expect(editor).toHaveText(data);
        await expect(page.locator('#boc')).toHaveValue(boc);
    }
});

test('keeps the cell when a TLB schema has no Tolk source', async ({ page }) => {
    await openBoc(page, '_ x:uint1 = First; _ y:uint1 = Second;', 'te6cckEBAQEAAwAAAcCO6ba2');
    const boc = await page.locator('#boc').inputValue();
    await page.locator('#schema-tabs').getByText('Tolk').click();
    await expect(page.locator('#abi .cm-placeholder')).toHaveText('Tolk source or ABI JSON');
    await expect(page.locator('#abi-error')).toContainText('Paste Tolk source or ABI JSON');
    await expect(page.locator('#root-type')).toBeHidden();
    await expect(page.locator('#boc')).toHaveValue(boc);
    await page.getByRole('tab', { name: 'TLB', exact: true }).click();
    await expect(page.locator('#data')).toContainText('"kind": "Second"');
});

test('exports the selected root independently of BoC and JSON and clears stale types', async ({ page }) => {
    await openBoc(page, '_ x:uint1 = First; _ y:uint1 = Second;', 'te6cckEBAQEAAwAAAcCO6ba2');
    await page.locator('#root-type').selectOption({ label: 'First' });
    await page.getByText('Export types', { exact: true }).click();
    const output = page.locator('#type-output');
    await expect(page.locator('#type-format option').first()).toHaveText('JSON Schema');
    await expect(page.locator('#type-format')).toHaveValue('json');
    await expect(output.locator('.hljs-attr').first()).toBeVisible();
    await expect(output).toHaveText(/"title": "First"/);
    await page.locator('#type-format').selectOption('typescript');
    await expect(output).toHaveText(/export type First =/);
    await expect(output.locator('.hljs-keyword').first()).toBeVisible();
    await page.locator('#boc').fill('broken');
    await page.locator('#data').fill('{');
    await page.locator('#type-format').selectOption('json');
    await expect(output).toHaveText(/"title": "First"/);
    await page.locator('#schema').fill('broken schema');
    await expect(output).toHaveText('');
    await expect(page.locator('#type-error')).not.toBeEmpty();
    await expect(page.locator('#copy-types')).toBeDisabled();
    await page.locator('#schema').fill('_ text:^SnakeString = Fixed;');
    await expect(output).toHaveText(/"title": "Fixed"/);
    await page.locator('#data').fill('{"kind":"Fixed","text":42}');
    await expect(page.locator('#data-error')).toContainText('SnakeString requires a string');
});

test('uses the same numeric root argument for decoding and both type exports', async ({ page }) => {
    await openBoc(page, '_ {n:#} {m:#} x:(## n) y:(## m) = Tree n m;', 'te6cckEBAQEAAwAAAeBQZwuW');
    await page.getByRole('spinbutton', { name: 'Tree argument n' }).fill('1');
    await page.getByRole('spinbutton', { name: 'Tree argument m' }).fill('1');
    await expect(page.locator('#data')).toContainText('"x": 1');
    await page.getByText('Export types', { exact: true }).click();
    await expect(page.locator('#type-output')).toHaveText(/"maximum": 1[,\n]/);
    await page.locator('#type-format').selectOption('typescript');
    await expect(page.locator('#type-output')).toHaveText(/export type Tree_1_1 =/);
});

test('shares the Data column between ML-DSA-44 fields and exported code', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./#mldsa44');
    const signature = page.locator('#data-form textarea').first();
    const summary = page.locator('#type-panel summary');
    const output = page.locator('#type-output');
    const bottomGap = (selector: string) =>
        page
            .locator(selector)
            .evaluate(
                (element) =>
                    element.closest('.data-field')!.getBoundingClientRect().bottom -
                    element.getBoundingClientRect().bottom,
            );
    await expect(signature).toBeVisible();
    const initialHeight = (await signature.boundingBox())!.height;
    expect(await bottomGap('#type-panel')).toBeLessThan(16);
    await summary.click();
    await expect(output).toContainText('MlDsa44');
    expect((await signature.boundingBox())!.height).toBeLessThan(initialHeight);
    expect(await bottomGap('#type-output')).toBeLessThan(16);
    const codeHeight = (await output.boundingBox())!.height;
    await page.setViewportSize({ width: 1440, height: 1200 });
    expect((await output.boundingBox())!.height).toBeGreaterThan(codeHeight);
    await summary.click();
    expect((await signature.boundingBox())!.height).toBeGreaterThan(initialHeight);
});

test('fills available form height with a SnakeString textarea', async ({ page }) => {
    await page.goto('./#inline-snakestring');
    const form = page.locator('#data-form');
    const input = form.getByRole('textbox', { name: 'text', exact: true });
    for (const viewport of [
        { width: 1440, height: 900 },
        { width: 1440, height: 650 },
        { width: 600, height: 900 },
    ]) {
        await page.setViewportSize(viewport);
        await expect(input).toBeVisible();
        await expect
            .poll(async () => {
                const outer = (await form.boundingBox())!;
                const inner = (await input.boundingBox())!;
                return outer.y + outer.height - inner.y - inner.height;
            })
            .toBeLessThan(35);
        const outer = (await form.boundingBox())!;
        const inner = (await input.boundingBox())!;
        expect(inner.height).toBeGreaterThan(80);
        expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
    }
});

test('edits Data through the default form and copies its JSON', async ({ page }) => {
    await page.goto('./#counter');
    const form = page.getByRole('tabpanel', { name: 'Form', exact: true });
    const value = form.getByRole('spinbutton', { name: 'value' });
    await expect(value).toHaveValue('42');
    const boc = await page.locator('#boc').inputValue();
    await value.fill('43');
    await expect(page.locator('#boc')).not.toHaveValue(boc);
    await page.evaluate(() =>
        Object.defineProperty(navigator, 'clipboard', {
            value: {
                writeText: (text: string) => {
                    document.body.dataset.copied = text;
                },
            },
        }),
    );
    await page.locator('#copy-data').click();
    expect(JSON.parse((await page.locator('body').getAttribute('data-copied'))!)).toEqual({
        kind: 'Counter',
        value: 43,
    });
    const json = page.getByRole('tab', { name: 'JSON', exact: true });
    await json.click();
    await page.locator('#data').fill('{"kind":"Counter","value":42}');
    await json.press('ArrowLeft');
    await expect(value).toHaveValue('42');
    await expect(page.locator('#boc')).toHaveValue(boc);
});

test('switches nested constructors and follows the selected root in the Data form', async ({ page }) => {
    await page.goto('./#tlb-share');
    const form = page.locator('#data-form');
    await form.getByLabel('payload type').selectOption({ label: 'boc' });
    await form.getByLabel('value type').selectOption({ label: 'hex' });
    await form
        .getByRole('group', { name: 'payload: Payload', exact: true })
        .first()
        .getByLabel('data', { exact: true })
        .fill('unfinished');
    await expect(page.locator('#data-error')).toBeEmpty();
    await expect(page.locator('#boc')).not.toHaveValue('');
    await openBoc(page, '_ x:uint1 = First; _ y:uint1 = Second;', 'te6cckEBAQEAAwAAAcCO6ba2');
    await page.getByRole('tab', { name: 'Form' }).click();
    await page.locator('#root-type').selectOption({ label: 'First' });
    await expect(form.getByLabel('x', { exact: true })).toBeVisible();
    await expect(form.getByLabel('y', { exact: true })).toHaveCount(0);
    await page.locator('#schema').fill('broken schema');
    await expect(form.getByLabel('x', { exact: true })).toHaveCount(0);
});

test('adds generator versions using the comment syntax of each export format', async ({ page }) => {
    await page.goto('./');
    await page.locator('#type-panel summary').click();
    for (const format of ['typescript', 'swift', 'func', 'python', 'go', 'kotlin']) {
        await page.locator('#type-format').selectOption(format);
        const runtime = format === 'typescript';
        const version = await page.locator(runtime ? '#runtime-version' : '#playground-version').innerText();
        const tool = runtime ? '@ton-community/tlb-runtime' : 'playground';
        const prefix = format === 'python' ? '#' : format === 'func' ? ';;' : '//';
        await expect(page.locator('#type-output')).toContainText(`${prefix} generated by ${tool} ${version}`);
    }
    await page.locator('#type-format').selectOption('json');
    await expect(page.locator('#type-output')).toContainText('"$schema"');
    expect(JSON.parse(await page.locator('#type-output').innerText())).toHaveProperty('$schema');
});

test('shows and copies TypeScript types and the encode/decode wrapper', async ({ page }) => {
    await page.goto('./#counter');
    await page.evaluate(() =>
        Object.defineProperty(navigator, 'clipboard', {
            value: {
                writeText: (text: string) => {
                    document.body.dataset.copied = text;
                },
            },
        }),
    );
    await page.locator('#type-panel summary').click();
    await page.locator('#type-format').selectOption('typescript');
    const tabs = page.locator('#export-tabs');
    await expect(tabs.getByRole('tab')).toHaveText(['schema.d.ts', 'schema.ts']);
    await expect(page.locator('#type-output')).toContainText('export type Counter');
    await tabs.getByRole('tab', { name: 'schema.ts', exact: true }).click();
    await expect(page.locator('#type-output')).toContainText('export function decode(cell: Cell): Schema.Counter');
    await expect(page.locator('#type-output')).toContainText('export function encode(value: Schema.Counter): Cell');
    await expect(page.locator('#type-output')).toContainText(
        `// generated by playground ${await page.locator('#playground-version').innerText()}`,
    );
    await page.locator('#copy-types').click();
    expect(await page.locator('body').getAttribute('data-copied')).toBe(
        await page.locator('#type-output').textContent(),
    );
    await tabs.getByRole('tab', { name: 'schema.d.ts', exact: true }).click();
    await expect(page.locator('#type-output')).toContainText('export type Counter');
});

test('views and copies Python, Go and Kotlin types', async ({ page }) => {
    await page.goto('./#tlb-share');
    await expect(page.locator('#data')).toContainText('Payload_data');
    await page.evaluate(() =>
        Object.defineProperty(navigator, 'clipboard', {
            value: {
                writeText: (text: string) => {
                    document.body.dataset.copied = text;
                },
            },
        }),
    );
    await page.locator('#type-panel summary').click();
    for (const [language, declaration] of [
        ['python', 'Payload = Union['],
        ['go', 'type Payload interface'],
        ['kotlin', 'sealed interface Payload'],
    ]) {
        await page.locator('#type-format').selectOption(language);
        const output = page.locator('#type-output');
        await expect(output).toHaveText(new RegExp(declaration.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        await expect(output.locator('span[class^=hljs-]').first()).toBeVisible();
        await page.locator('#copy-types').click();
        expect(await page.locator('body').getAttribute('data-copied')).toBe(await output.textContent());
    }
});

test('fits long Fift and tlbc reports inside the desktop viewport', async ({ page }) => {
    await page.goto('./#mldsa44');
    const report = page.locator('#tlbc-output');
    await expect(report).toContainText('type size =256+2R');
    for (const [width, height] of [
        [1440, 900],
        [1120, 600],
    ]) {
        await page.setViewportSize({ width, height });
        const editor = (await page.locator('.schema-input').boundingBox())!;
        const panel = (await page.locator('#tlbc-panel').boundingBox())!;
        expect(Math.abs(editor.height - panel.height)).toBeLessThanOrEqual(1);
        expect(await report.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        expect(await page.locator('#cell-fift').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(height);
    }
    await page.setViewportSize({ width: 1920, height: 960 });
    await expect.poll(() => report.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
    expect(await page.locator('#schema-editor .cm-scroller').evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(
        true,
    );
    expect((await page.locator('#tlbc-panel').boundingBox())!.height).toBeGreaterThan(
        (await page.locator('#schema-editor').boundingBox())!.height,
    );
    await page.setViewportSize({ width: 1800, height: 1200 });
    await page.goto('./#counter');
    await expect(report).toContainText('Counter');
    expect(await report.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
    expect((await page.locator('#tlbc-panel').boundingBox())!.height).toBeLessThan(
        (await page.locator('#schema-editor').boundingBox())!.height,
    );
});

test('shows the tlbc report by default and updates it with the TLB schema', async ({ page }) => {
    await page.goto('./#mldsa44');
    const report = page.locator('#tlbc-output');
    await expect(report).toContainText('type size =256+2R');
    await expect(report).toContainText('SnakeBytes 2420');
    await expect(page.locator('#type-panel')).not.toHaveAttribute('open');
    await page.locator('#schema').fill('broken schema');
    await expect(report).toContainText('schema.tlb:1:');
    await page.locator('#schema').fill('item$0 x:uint8 = Item;');
    await expect(report).toContainText('type size =9 (fixed)');
    await expect(report).not.toContainText('MlDsa44');
    await page.getByRole('tab', { name: 'Tolk', exact: true }).click();
    await expect(page.locator('#tlbc-panel')).toBeHidden();
});

test('generates C++ files and reports tlbc errors', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#data')).toContainText('Counter');
    await page.locator('#schema').fill('item$0 x:uint8 = Item;');
    await page.locator('#type-panel summary').click();
    await page.locator('#type-format').selectOption('cpp');
    const files = page.locator('#export-tabs');
    await expect(files.locator('button')).toHaveCount(2);
    for (const name of await files.locator('button').allTextContents()) {
        await files.getByRole('tab', { name, exact: true }).click();
        await expect(page.locator('#type-output')).toContainText('Item');
        await expect(page.locator('#type-output')).toContainText(
            `// generated by tlbc ${await page.locator('#tlbc-version').innerText()}`,
        );
        await expect(page.locator('#type-output .hljs-keyword').first()).toBeVisible();
        await expect(page.locator('#copy-types')).toBeEnabled();
    }
    await page.locator('#schema').fill('unfinished');
    await expect(page.locator('#type-error')).not.toBeEmpty();
    await expect(page.locator('#copy-types')).toBeDisabled();
});

test('exports Share to C++ with builtin SnakeString', async ({ page }) => {
    await page.goto('./#tlb-share');
    await expect(page.locator('#schema')).not.toContainText('string#_');
    await page.locator('#type-panel summary').click();
    await page.locator('#type-format').selectOption('cpp');
    await page.locator('#export-tabs').getByRole('tab', { name: 'schema-auto.cpp', exact: true }).click();
    await expect(page.locator('#type-output')).toContainText('t_SnakeString');
    await expect(page.locator('#type-error')).toBeEmpty();
    await expect(page.locator('#copy-types')).toBeEnabled();
});

test('exports Share from Tolk to C++ with built-in SnakeString', async ({ page }) => {
    await page.goto('./#tlb-share');
    await page.locator('#schema-tabs').getByText('Tolk', { exact: true }).click();
    await expect(page.locator('#abi')).toContainText('contract Share');
    const abi = await page.locator('#abi').innerText();
    await page.locator('#type-panel summary').click();
    await page.locator('#type-format').selectOption('cpp');
    await page.locator('#export-tabs').getByRole('tab', { name: 'schema-auto.cpp', exact: true }).click();
    await expect(page.locator('#type-output')).toContainText('t_SnakeString');
    await expect(page.locator('#type-error')).toBeEmpty();
    await expect(page.locator('#copy-types')).toBeEnabled();
    await expect(page.locator('#abi')).toHaveText(abi, { useInnerText: true });
});

test('keeps the original Tolk source across tabs and shares it with the cell', async ({ page }) => {
    await page.goto('./#tolk-abi-counter');
    const formats = page.locator('#schema-tabs');
    await expect(page.getByRole('spinbutton', { name: 'value', exact: true })).toHaveValue('42');
    const abi = await page.locator('#abi').innerText();
    const boc = await page.locator('#boc').inputValue();
    await formats.getByText('TLB', { exact: true }).click();
    await expect(page.locator('#schema')).toContainText('Counter');
    await formats.getByText('Tolk').click();
    await expect(page.locator('#abi')).toHaveText(abi, { useInnerText: true });
    await page.locator('#share').click();
    await expect(page).toHaveURL(/#share=/);
    await page.reload();
    await expect(page.locator('#abi')).toHaveText(abi, { useInnerText: true });
    await expect(page.locator('#boc')).toHaveValue(boc);
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    await page.locator('#data').fill('{"$":"Counter","value":"42"}');
    await expect(page.locator('#data-error')).toBeEmpty();
    await expect(page.locator('#boc')).toHaveValue(boc);
});

test('copies the visible schema, BoC, JSON, active export and inspection independently', async ({ page }) => {
    await page.goto('./#tolk-abi-counter');
    await expect(page.getByRole('spinbutton', { name: 'value', exact: true })).toHaveValue('42');
    await page.evaluate(() =>
        Object.defineProperty(navigator, 'clipboard', {
            value: {
                writeText: (text: string) => {
                    document.body.dataset.copied = text;
                },
            },
        }),
    );
    const copy = async (name: string, expected: string | RegExp) => {
        const button = page.getByRole('button', { name, exact: true });
        await button.click();
        await expect(page.locator('body')).toHaveAttribute('data-copied', expected);
        await expect(button).toHaveClass(/copied/);
    };
    await page.getByRole('tab', { name: 'TLB', exact: true }).click();
    await expect(page.locator('#schema')).toContainText('Counter');
    await copy('Copy schema', await page.locator('#schema').innerText());
    await page.getByRole('tab', { name: 'Tolk', exact: true }).click();
    await copy('Copy schema', /contract Counter/);
    await copy('Copy BoC', await page.locator('#boc').inputValue());
    await copy('Copy Data as JSON', /"value": "42"/);
    await page.locator('#type-panel summary').click();
    await page.locator('#type-format').selectOption('typescript');
    await expect(page.locator('#type-output')).toContainText('Counter');
    await copy('Copy selected export', await page.locator('#type-output code').innerText());
    await copy(
        'Copy Fift',
        /1 cell[^]*#0 · Root · Ordinary · 8 bits · 0 refs · depth 0\n\/\/ hash [a-f0-9]{64}\n<b x\{2A\} s,\nb>$/i,
    );
    const hash = page.locator('#cell-fift button').first();
    await hash.click();
    await expect(page.locator('body')).toHaveAttribute('data-copied', (await hash.innerText()).trim());
    await expect(page.locator('#cell-fift')).toBeVisible();
    await expect(page).toHaveURL(/#tolk-abi-counter$/);
});

test('aligns editors and keeps copy feedback inside each button', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.goto('./#comments');
    await expect(page.locator('#data')).toContainText('Flag');
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } }));
    const boxes = () =>
        page.locator('#schema-editor, #boc, #data-form, #share, #share-data').evaluateAll((elements) =>
            elements.map((el) => {
                const { x, y, width } = el.getBoundingClientRect();
                return { id: el.id, x, y, width };
            }),
        );
    const before = await boxes();
    expect(
        new Set(before.filter((box) => ['schema-editor', 'boc', 'data-form'].includes(box.id)).map((box) => box.y))
            .size,
    ).toBe(1);
    for (const id of ['share', 'share-data']) {
        await page.locator('#' + id).click();
        await expect(page.locator('#' + id)).toHaveClass(/copied/);
        await expect(page.locator('#' + id + '-announcement')).toHaveText('Link copied to clipboard');
        expect(await boxes()).toEqual(before);
    }
    await expect(page.locator('#share-data')).toHaveAccessibleName('Share schema and Data');
    const schema = page.getByRole('tab', { name: 'TLB', exact: true });
    await schema.focus();
    await schema.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Tolk' })).toBeFocused();
    await expect(page.getByRole('tabpanel', { name: 'Tolk' })).toBeVisible();
});

for (const format of ['TLB', 'Tolk']) {
    test(`all Share buttons preserve ${format} and choose BoC or unfinished Data`, async ({ page }) => {
        await page.goto(format === 'TLB' ? './#counter' : './#tolk-abi-counter');
        const source = page.locator(format === 'TLB' ? '#schema' : '#abi');
        await expect(source).toContainText('Counter');
        const originalView = await source.innerText();
        const original = format === 'TLB' ? originalView : counterSource;
        const originalBoc = await page.locator('#boc').inputValue();
        for (const id of ['share-schema', 'share', 'share-data']) {
            for (const invalid of [false, true]) {
                await page.getByRole('tab', { name: 'JSON', exact: true }).click();
                if (invalid) await page.locator('#data').fill('{"unfinished":');
                const button = page.locator('#' + id);
                await expect(button.locator(':scope > svg')).toBeVisible();
                const previousUrl = page.url();
                await button.click();
                await expect.poll(() => page.url()).not.toBe(previousUrl);
                await expect(page).toHaveURL(/#share=/);
                const encoded = new URL(page.url()).hash.slice(7);
                const bytes = encoded.startsWith('deflate.')
                    ? inflateRawSync(Buffer.from(encoded.slice(8), 'base64url'))
                    : Buffer.from(encoded, 'base64url');
                const slice = Cell.fromBoc(bytes)[0].beginParse();
                expect(slice.loadUint(8)).toBe(1);
                expect(slice.loadUint(2)).toBe(format === 'TLB' ? 1 : 3);
                expect(slice.loadRef().beginParse().loadStringTail()).toBe(original);
                expect(slice.loadUint(2)).toBe(invalid ? 2 : 1);
                await page.reload();
                await expect(source).toHaveText(originalView, { useInnerText: true });
                if (invalid) {
                    await expect(page.locator('#data')).toHaveText('{"unfinished":');
                    await expect(page.locator('#boc')).toHaveValue('');
                    await page.locator('#boc').fill(originalBoc);
                } else await expect(page.locator('#boc')).toHaveValue(originalBoc);
            }
        }
    });
}

test('shares the active schema tab after switching formats', async ({ page }) => {
    await page.goto('./#tolk-abi-counter');
    await expect(page.locator('#abi')).toContainText('Counter');
    for (const id of ['share-schema', 'share', 'share-data']) {
        for (const format of ['TLB', 'Tolk']) {
            await page.locator('#schema-tabs').getByRole('tab', { name: format, exact: true }).click();
            const editor = page.locator(format === 'TLB' ? '#schema' : '#abi');
            await expect(editor).toContainText('Counter');
            const source = format === 'TLB' ? await editor.innerText() : counterSource;
            const previousUrl = page.url();
            await page.locator('#' + id).click();
            await expect.poll(() => page.url()).not.toBe(previousUrl);
            await expect(page).toHaveURL(/#share=/);
            const encoded = new URL(page.url()).hash.slice(7);
            const bytes = encoded.startsWith('deflate.')
                ? inflateRawSync(Buffer.from(encoded.slice(8), 'base64url'))
                : Buffer.from(encoded, 'base64url');
            const slice = Cell.fromBoc(bytes)[0].beginParse();
            expect(slice.loadUint(8)).toBe(1);
            expect(slice.loadUint(2)).toBe(format === 'TLB' ? 1 : 3);
            expect(slice.loadRef().beginParse().loadStringTail()).toBe(source);
        }
    }
});

test('edits ByteChain fields as hex or Base64 without changing the original bytes', async ({ page }) => {
    await page.goto('./#mldsa44-chain');
    const form = page.locator('#data-form');
    const signature = form.getByRole('textbox', { name: 'signature', exact: true });
    const format = form.getByRole('combobox', { name: 'signature format' });
    const boc = page.locator('#boc');
    await expect(signature).toHaveValue(/^e5c993b8[0-9a-f]{4832}$/);
    const sizes = form.locator('.formatted-field small');
    await expect(sizes).toHaveText(['2420 bytes · 20 cells', '1312 bytes · 11 cells']);
    const original = Cell.fromBase64(await boc.inputValue());
    const hex = await signature.inputValue();
    const base64 = Buffer.from(hex, 'hex').toString('base64');
    await format.selectOption('base64');
    await expect(signature).toHaveValue(base64);
    await signature.fill('!');
    await expect(boc).toHaveValue('');
    await expect(form).toContainText('Invalid Base64');
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    await page.getByRole('tab', { name: 'Form', exact: true }).click();
    await expect(format).toHaveValue('base64');
    await expect(signature).toHaveValue('!');
    await signature.fill(base64);
    await expect(boc).not.toHaveValue('');
    expect(Cell.fromBase64(await boc.inputValue()).equals(original)).toBe(true);
    await format.selectOption('hex');
    await expect(signature).toHaveValue(hex);
    await signature.fill(hex.slice(2));
    await expect(sizes.first()).toHaveText('2419 of 2420 bytes · 20 cells');
    await expect(boc).toHaveValue('');
    await signature.fill(hex + '00');
    await expect(sizes.first()).toHaveText('2421 of 2420 bytes · 20 cells');
    await expect(boc).toHaveValue('');
    await signature.fill('00' + hex.slice(2));
    await expect(sizes.first()).toHaveText('2420 bytes · 20 cells');
    await expect(boc).not.toHaveValue('');
    expect(
        Cell.fromBase64(await boc.inputValue())
            .refs[0].beginParse()
            .loadUint(8),
    ).toBe(0);
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    await expect(page.locator('#data')).toContainText('"signature": "00c993b8');
});

test('displays the ML-DSA-44 hash in hex and preserves its decimal JSON value', async ({ page }) => {
    await page.goto('./#mldsa44');
    const form = page.locator('#data-form');
    const format = form.getByLabel('hash format');
    const hash = form.getByLabel('hash', { exact: true });
    const boc = page.locator('#boc');
    await expect(format).toHaveValue('hex');
    const original = await boc.inputValue();
    const decimal = Cell.fromBase64(original).beginParse().loadUintBig(256).toString();
    const hex = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
    await expect(hash).toHaveValue(hex);
    await expect.poll(() => hash.evaluate((field) => field.scrollWidth <= field.clientWidth)).toBe(true);
    await format.selectOption('decimal');
    await expect(hash).toHaveValue(decimal);
    await format.selectOption('hex');
    await expect(hash).toHaveValue(hex);
    await expect(boc).toHaveValue(original);
    await hash.fill('2a');
    await hash.blur();
    await expect(hash).toHaveValue('2a'.padStart(64, '0'));
    await format.selectOption('decimal');
    await expect(hash).toHaveValue('42');
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    await expect(page.locator('#data')).toContainText('"hash": "42"');
    await page.getByRole('tab', { name: 'Form', exact: true }).click();
    await format.selectOption('decimal');
    const max = 2n ** 256n - 1n;
    await hash.fill(max.toString());
    await format.selectOption('hex');
    await expect(hash).toHaveValue('f'.repeat(64));
    expect(
        Cell.fromBase64(await boc.inputValue())
            .beginParse()
            .loadUintBig(256),
    ).toBe(max);
    await hash.fill('g');
    await expect(boc).toHaveValue('');
    await hash.fill(hex);
    expect(Cell.fromBase64(await boc.inputValue()).equals(Cell.fromBase64(original))).toBe(true);
});

test('defaults to decimal for other wide integers', async ({ page }) => {
    const sample = catalog.find(({ id }) => id === 'mldsa44')!;
    await openBoc(page, (sample.schema as string).replace('hash:uint256', 'value:uint256'), sample.boc);
    await page.getByRole('tab', { name: 'Form', exact: true }).click();
    const form = page.locator('#data-form');
    const format = form.getByLabel('value format');
    const value = form.getByLabel('value', { exact: true });
    await expect(format).toHaveValue('decimal');
    await expect(value).toHaveValue(Cell.fromBase64(sample.boc).beginParse().loadUintBig(256).toString());
    await value.fill('0');
    await format.selectOption('hex');
    await expect(value).toHaveValue('0'.repeat(64));
});

test('keeps invalid integer drafts without encoding zero or inferring the base', async ({ page }) => {
    await page.goto('./#mldsa44');
    const form = page.locator('#data-form');
    const format = form.getByLabel('hash format');
    const hash = form.getByLabel('hash', { exact: true });
    const boc = page.locator('#boc');
    await expect(format).toHaveValue('hex');
    await hash.fill('');
    await expect(boc).toHaveValue('');
    await format.selectOption('decimal');
    await expect(hash).toHaveValue('');
    await hash.fill('0x10');
    await expect(boc).toHaveValue('');
    await page.getByRole('tab', { name: 'JSON', exact: true }).click();
    await page.getByRole('tab', { name: 'Form', exact: true }).click();
    await expect(format).toHaveValue('decimal');
    await expect(hash).toHaveValue('0x10');
    await hash.fill((2n ** 256n).toString());
    await expect(boc).toHaveValue('');
    await hash.fill('16');
    await expect(boc).not.toHaveValue('');
    await format.selectOption('hex');
    await expect(hash).toHaveValue('10'.padStart(64, '0'));
});

test('preserves signed integers and keeps the mobile form within the viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    const sample = catalog.find(({ id }) => id === 'mldsa44')!;
    await openBoc(page, (sample.schema as string).replace('hash:uint256', 'amount:int256'), sample.boc);
    await page.getByRole('tab', { name: 'Form', exact: true }).click();
    const form = page.locator('#data-form');
    const format = form.getByLabel('amount format');
    const amount = form.getByLabel('amount', { exact: true });
    const min = -(2n ** 255n);
    await amount.fill(min.toString());
    await format.selectOption('hex');
    await expect(amount).toHaveValue('-8' + '0'.repeat(63));
    await format.selectOption('decimal');
    await expect(amount).toHaveValue(min.toString());
    expect(
        Cell.fromBase64(await page.locator('#boc').inputValue())
            .beginParse()
            .loadIntBig(256),
    ).toBe(min);
    expect(await form.evaluate((field) => field.scrollWidth <= field.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('compares ML-DSA-44 signature lengths on the same BoC', async ({ page }) => {
    await page.goto('./#mldsa44');
    const picker = page.locator('#docs-sample');
    const boc = page.locator('#boc');
    const signature = page.locator('#data-form').getByLabel('signature', { exact: true });
    await expect(page.locator('#schema')).toContainText('SnakeBytes 2420');
    await expect(page.locator('#schema')).toContainText('SnakeBytes 1312');
    await expect(boc).not.toHaveValue('');
    const original = await boc.inputValue();
    const shorter = (await signature.inputValue()).slice(2);
    await signature.fill(shorter);
    await expect(boc).toHaveValue('');
    await picker.selectOption({ label: 'ML-DSA-44 · SnakeData' });
    await expect(boc).toHaveValue(original);
    await signature.fill(shorter);
    await expect(boc).not.toHaveValue(original);
    await expect(boc).not.toHaveValue('');
    await picker.selectOption({ label: 'ML-DSA-44 · ByteChain' });
    await expect(boc).toHaveValue(original);
    await signature.fill(shorter);
    await expect(boc).toHaveValue('');
});

test('exports the ML-DSA-44 byte chains to both C++ files', async ({ page }) => {
    await page.goto('./#mldsa44-chain');
    await expect(page.locator('#schema')).toContainText('ByteChain 2420 20');
    await expect(page.locator('#schema')).toContainText('ByteChain 1312 11');
    await page.locator('#type-panel summary').click();
    await page.locator('#type-format').selectOption('cpp');
    for (const name of ['schema-auto.h', 'schema-auto.cpp']) {
        await page.locator('#export-tabs').getByRole('tab', { name, exact: true }).click({ timeout: 10000 });
        await expect(page.locator('#type-error')).toBeEmpty();
        await expect(page.locator('#type-output')).toContainText('ByteChain');
        await expect(page.locator('#type-output')).toContainText('MlDsa44');
    }
});

test('serves social previews for the playground and tlbc', async ({ page }) => {
    for (const [path, name] of [
        ['./', 'preview'],
        ['./tlbc/', 'tlbc'],
    ]) {
        await page.goto(path);
        const image = new URL('social/' + name + '.png', 'https://ilyar.github.io/tlb/');
        await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', image.href);
        await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', image.href);
        const response = await page.request.get('./social/' + name + '.png');
        expect(response.headers()['content-type']).toContain('image/png');
        const png = await response.body();
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 600]);
    }
    const preview = page.getByRole('heading', { level: 1, name: 'tlbc@experimental' }).locator('img');
    await expect(preview).toHaveAttribute('src', /\.svg(\?|$)/);
    await expect(preview).toHaveJSProperty('naturalWidth', 1200);
    await expect(preview).toHaveJSProperty('naturalHeight', 600);
    await expect(page.locator('.snake-page nav')).toHaveCSS('display', 'flex');
});

test('keeps the tlbc preview and install commands within the page', async ({ page }) => {
    await page.goto('./tlbc/');
    const preview = page.locator('h1 img');
    const command = page.locator('.install-command pre');
    await expect(command).toHaveCount(1);
    for (const width of [1280, 320]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(preview).toBeInViewport({ ratio: 1 });
        await expect(command).toHaveCSS('white-space', 'pre');
        if (width === 1280) expect(await command.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
});

test('copies the full install command on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('./tlbc/');
    const button = page.getByRole('button', { name: 'Copy install command' });
    const command = [
        "cat >> .npmrc <<'EOF'",
        '@ilyar:registry=https://npm.pkg.github.com',
        '//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}',
        'EOF',
        'export NODE_AUTH_TOKEN="$(gh auth token -h github.com)"',
        'npm install @ilyar/tlbc@experimental',
    ].join('\n');
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport();
    const icon = button.locator('svg:visible');
    await expect(icon.locator('use')).toHaveAttribute('href', /iconly\.svg#copy$/);
    await expect.poll(() => icon.evaluate((el: SVGSVGElement) => el.getBBox().width)).toBeGreaterThan(0);
    await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: async (value: string) => (document.body.dataset.clipboard = value) },
        });
    });
    await button.click();
    expect(await page.locator('body').getAttribute('data-clipboard')).toBe(command);
    await expect(button).toHaveClass(/copied/);
    await expect(icon.locator('use')).toHaveAttribute('href', /iconly\.svg#tick$/);
    await expect(page.locator('#copy-install-announcement')).toHaveText('Copied to clipboard');
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    await button.click();
    await expect(button).not.toHaveClass(/copied/);
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(command);
});

test('exports SnakeBytes and SnakeData to C++ with tlbc', async ({ page }) => {
    await page.goto('./#counter');
    const tlbcPage = new URL('./tlbc/', page.url());
    await page.getByRole('link', { name: 'tlbc', exact: true }).click();
    await expect(page).toHaveURL(tlbcPage.href);
    await expect(page.getByRole('link', { name: 'TON PR #2593' })).toHaveAttribute(
        'href',
        'https://github.com/ton-blockchain/ton/pull/2593',
    );
    await expect(page.getByRole('link', { name: 'tlbc@experimental' })).toHaveAttribute(
        'href',
        'https://github.com/ilyar/tlb/pkgs/npm/tlbc',
    );
    await expect(page.locator('#patches')).toHaveText('Playground patches');
    await expect(page.getByRole('link', { name: 'e05ed9e' })).toHaveAttribute(
        'href',
        'https://github.com/ton-blockchain/ton/commit/e05ed9eb8681d3b008b128d0feae8e2594df382d',
    );
    await page.getByRole('link', { name: 'SnakeBytes 129' }).click();
    const form = page.locator('#data-form');
    await expect(form).toContainText('129 bytes · 2 cells');
    await expect(form.getByLabel('data', { exact: true })).toHaveValue('61'.repeat(127) + '6263');
    await page.locator('#type-panel summary').click();
    const format = page.locator('#type-format');
    await expect(format.locator('option').filter({ hasText: 'C++' })).toHaveCount(1);
    await format.selectOption('cpp');
    await page.locator('#export-tabs').getByRole('tab', { name: 'schema-auto.cpp', exact: true }).click();
    await expect(page.locator('#type-output')).toContainText('t_SnakeBytes_129');
    await expect(page.locator('#type-output')).toContainText(
        'tlbc ' + (await page.locator('#tlbc-version').innerText()),
    );
    await page.locator('#docs-sample').selectOption({ label: 'SnakeData' });
    await expect(form).toContainText('SnakeData');
    await expect(page.locator('#type-output')).toContainText('SnakeData');
    await form.getByLabel('data', { exact: true }).fill('ff');
    await expect(page.locator('#boc')).not.toHaveValue('');
});

for (const [id, signatureType, keyType] of [
    ['mldsa44', 'SnakeBytes2420', 'SnakeBytes1312'],
    ['mldsa44-data', 'SnakeData', 'SnakeData'],
    ['mldsa44-chain', 'Signature', 'PublicKey'],
]) {
    test(`edits ${id} in Tolk and returns to TLB`, async ({ page }) => {
        await page.goto('./#' + id);
        const form = page.locator('#data-form');
        const signature = form.getByLabel('signature', { exact: true });
        const key = form.getByLabel('public_key', { exact: true });
        const boc = page.locator('#boc');
        await expect(signature).toHaveValue(/^e5c993b8/);
        const original = await boc.inputValue();
        const hex = await signature.inputValue();
        const publicKey = await key.inputValue();
        const tabs = page.locator('#schema-tabs');
        const pr = page.getByRole('link', { name: 'ML-DSA-44 in TON PR #2671' });
        const url = 'https://github.com/ton-blockchain/ton/pull/2671';
        await expect(pr).toHaveAttribute('href', url);
        await tabs.getByText('Tolk').click();
        await expect(page.locator('#abi')).toContainText('signature: ' + signatureType);
        await expect(page.locator('#abi')).toContainText('public_key: ' + keyType);
        await expect(page.locator('#tolk-status')).toBeEmpty();
        await expect(form).toContainText('signature: ' + signatureType);
        await expect(form).toContainText('public_key: ' + keyType);
        await expect(pr).toHaveAttribute('href', url);
        await expect(signature).toHaveValue(hex);
        await expect(key).toHaveValue(publicKey);
        await signature.fill(hex.slice(2));
        if (id === 'mldsa44-data') {
            await expect(boc).not.toHaveValue('');
            await expect(boc).not.toHaveValue(original);
            await expect(form).toContainText('2419 bytes · 20 cells');
        } else {
            await expect(boc).toHaveValue('');
            await expect(form).toContainText('2419 of 2420 bytes');
        }
        await signature.fill('00' + hex.slice(2));
        await expect(boc).toHaveValue(/.+/);
        await tabs.getByText('TLB', { exact: true }).click();
        await expect(page.locator('#schema')).toBeVisible();
        await expect(signature).toHaveValue('00' + hex.slice(2));
        await signature.fill(hex);
        await expect
            .poll(async () => Cell.fromBase64(await boc.inputValue()).equals(Cell.fromBase64(original)))
            .toBe(true);
    });
}

test('updates the ML-DSA-44 ABI after editing Tolk', async ({ page }) => {
    await page.goto('./#mldsa44-chain');
    await page.locator('#schema-tabs').getByText('Tolk').click();
    await expect(page.locator('#abi')).toContainText('contract MlDsa44Verifier');
    await page.locator('#type-panel summary').click();
    const output = page.locator('#type-output');
    await expect(page.locator('#type-format option[value="tolk"]')).toHaveCount(0);
    await page.locator('#type-format').selectOption('abi');
    await expect(output).toContainText('"public_key"');
    await expect(page.locator('#type-error')).toBeEmpty();
    await expect(page.locator('#copy-types')).toBeEnabled();
    const source = readFileSync(new URL('../data/mldsa44-chain.tolk', import.meta.url), 'utf8');
    await page.locator('#abi').fill(source.replaceAll('public_key', 'other_key'));
    await expect(output).toContainText('"other_key"');
});
