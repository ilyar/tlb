import { Cell } from '@ton/core';

import { addressField, bitsField, byteField, integerField } from './formatted-field';
import type { FormSchema as Schema } from './form-schema';

// Preserve unfinished JSON inside a structured field when switching tabs or copying Data.
class JsonDraft {
    readonly text: string;
    constructor(text: string) {
        this.text = text;
    }
}

type Value = JsonDraft | null | boolean | number | string | Value[] | { [key: string]: Value };
type Edit = (value: Value | undefined, rebuild?: boolean) => void;

function record(value: Value | undefined) {
    return value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof JsonDraft)
        ? value
        : undefined;
}

function serialize(value: Value): string {
    if (value instanceof JsonDraft) return value.text;
    if (Array.isArray(value)) return '[' + value.map(serialize).join(', ') + ']';
    if (value && typeof value === 'object') {
        return (
            '{' +
            Object.entries(value)
                .map(([key, item]) => JSON.stringify(key) + ': ' + serialize(item))
                .join(', ') +
            '}'
        );
    }
    return JSON.stringify(value);
}

export function renderDataForm(host: HTMLElement, schema: Schema, text: string, update: (text: string) => void) {
    let data: Value | undefined = text.trim() ? JSON.parse(text) : undefined;
    const resolve = (node: Schema): Schema => {
        const ref = node.$ref ?? node.allOf?.[0]?.$ref;
        return ref
            ? {
                  ...schema.definitions?.[ref.slice('#/definitions/'.length)],
                  ...Object.fromEntries(Object.entries(node).filter(([key]) => key !== '$ref' && key !== 'allOf')),
              }
            : node;
    };

    function field(source: Schema, value: Value | undefined, name: string, edit: Edit, depth: number): HTMLElement {
        const node = resolve(source);
        const obj = record(value);
        if (node.cellOf && depth < 24) {
            return field(
                node.cellOf,
                obj?.ref,
                name,
                (ref, rebuild) => edit({ ...obj, ref: ref ?? null }, rebuild),
                depth + 1,
            );
        }
        if (
            (node.rawAddress || node['x-tlb-type'] === 'MsgAddressInt') &&
            (value === undefined || typeof value === 'string')
        )
            return addressField(name, value ?? '', !!node.rawAddress, edit);
        const fixedBits = /^bits(\d+)$/.exec(node['x-tlb-type'] ?? '');
        if (node.sliceBits !== undefined || fixedBits) {
            const key = node.sliceBits !== undefined ? '$slice' : '$bits';
            const bits = obj?.[key];
            if (value === undefined || typeof bits === 'string')
                return bitsField(
                    name,
                    node.sliceBits ?? Number(fixedBits![1]),
                    typeof bits === 'string' ? bits : '',
                    key === '$slice',
                    (text) => edit({ [key]: text }),
                );
        }
        if (node.byteLength !== undefined && (value === undefined || typeof value === 'string'))
            return byteField(name, node.title!, node.byteLength, value ?? '', edit);
        if (
            node['x-tlb-type'] === 'bigint' &&
            (value === undefined || typeof value === 'string' || typeof value === 'number')
        )
            return integerField(
                name,
                node.title ?? node.description ?? 'int',
                node.bitWidth,
                String(value ?? ''),
                edit,
            );
        const group = document.createElement('fieldset');
        const legend = document.createElement('legend');
        legend.textContent = depth === 0 ? (node.title ?? name) : node.title ? `${name}: ${node.title}` : name;
        group.append(legend);
        const row = document.createElement('label');
        row.textContent = node.title ? `${name}: ${node.title}` : name;
        if (node.oneOf && depth < 24 && !obj?.$external) {
            const variants = node.oneOf.map(resolve);
            const select = document.createElement('select');
            select.setAttribute('aria-label', name + ' type');
            for (const [index, variant] of variants.entries()) {
                const label = String(
                    variant.constructorLabel ??
                        variant.properties?.[variant.discriminator ?? 'kind']?.const ??
                        variant.type ??
                        index,
                );
                const prefix = node.title + '_';
                select.add(new Option(label.startsWith(prefix) ? label.slice(prefix.length) : label, String(index)));
            }
            const selected = variants.findIndex((v) =>
                v.properties?.[v.discriminator ?? 'kind']
                    ? v.properties[v.discriminator ?? 'kind'].const === obj?.[v.discriminator ?? 'kind']
                    : v.type === 'null'
                      ? value === null
                      : v.type === 'integer'
                        ? typeof value === 'number'
                        : value !== null && v.type === typeof value,
            );
            select.value = String(Math.max(0, selected));
            const variant = variants[Number(select.value)];
            select.onchange = () => edit(initial(variants[Number(select.value)]), true);
            group.append(select);
            if (variant.type !== 'null') {
                const body = field(variant, value, name, edit, depth + 1);
                if (body.tagName === 'FIELDSET')
                    group.append(...Array.from(body.children).filter((child) => child.tagName !== 'LEGEND'));
                else group.append(body);
            }
            return group;
        }
        if (node.properties && depth < 24 && value === undefined && depth > 0) {
            const add = document.createElement('button');
            add.type = 'button';
            add.textContent = 'Add ' + name;
            add.onclick = () => edit(initial(node), true);
            return add;
        }
        if (node.properties && depth < 24) {
            let current = { ...obj };
            const discriminator = node.discriminator ?? 'kind';
            const kind = node.properties[discriminator]?.const;
            if (kind !== undefined) current[discriminator] = kind;
            if (depth === 0 && !node.title && typeof kind === 'string') legend.textContent = kind;
            if (node.constructorLabel && node.constructorLabel !== node.title) legend.title = node.constructorLabel;
            for (const [key, child] of Object.entries(node.properties)) {
                if (child.const !== undefined) {
                    current[key] = child.const;
                    continue;
                }
                const set: Edit = (next, rebuild) => {
                    if (next === undefined) delete current[key];
                    else current = { ...current, [key]: next };
                    edit(current, rebuild);
                };
                if (!node.required?.includes(key)) {
                    const label = document.createElement('label');
                    const toggle = document.createElement('input');
                    toggle.type = 'checkbox';
                    toggle.checked = Object.hasOwn(current, key);
                    toggle.onchange = () => set(toggle.checked ? initial(resolve(child)) : undefined, true);
                    label.append(toggle, key);
                    group.append(label);
                    if (!toggle.checked) continue;
                }
                group.append(field(child, current[key], key, set, depth + 1));
            }
            if (Object.keys(current).some((key) => !obj || !Object.hasOwn(obj, key)) && group.children.length === 1) {
                const apply = document.createElement('button');
                apply.type = 'button';
                apply.textContent = 'Use ' + (kind ?? name);
                apply.onclick = () => edit(current, true);
                group.append(apply);
            }
            return group;
        }

        const wrapper = obj && ['$bits', '$cell'].find((key) => typeof obj[key] === 'string');
        const scalar = wrapper ? obj![wrapper] : value;
        if (node.type === 'boolean' && !wrapper) {
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.checked = value === true;
            input.onchange = () => edit(input.checked);
            row.prepend(input);
        } else if (node.type === 'integer' || node.type === 'string' || wrapper) {
            const input =
                node.type === 'string' && node.description?.includes('SnakeString')
                    ? document.createElement('textarea')
                    : document.createElement('input');
            if (input instanceof HTMLInputElement && node.type === 'integer') {
                input.type = 'number';
                if (node.minimum !== undefined) input.min = String(node.minimum);
                if (node.maximum !== undefined) input.max = String(node.maximum);
            }
            if (input instanceof HTMLInputElement && node.pattern) input.pattern = node.pattern;
            input.setAttribute('aria-label', name);
            input.value = scalar == null ? '' : String(scalar);
            input.oninput = () => {
                if (wrapper) edit({ [wrapper]: input.value });
                else if (node['x-tlb-type'] === 'Cell') edit({ $cell: input.value });
                else if (node.type === 'string' && node['x-tlb-type']?.startsWith('bits')) edit({ $bits: input.value });
                else if (node.type === 'integer')
                    edit(input.value === '' ? undefined : node.decimalString ? input.value : Number(input.value));
                else edit(input.value);
            };
            row.append(input);
        } else {
            const input = document.createElement('textarea');
            input.value =
                value instanceof JsonDraft ? value.text : value === undefined ? '' : JSON.stringify(value, null, 2);
            input.setAttribute('aria-label', name);
            input.placeholder = 'JSON';
            input.oninput = () => {
                try {
                    const next = JSON.parse(input.value);
                    input.setCustomValidity('');
                    edit(next);
                } catch {
                    input.setCustomValidity('Enter valid JSON');
                    edit(new JsonDraft(input.value));
                }
            };
            row.append(input);
        }
        return row;
    }

    function initial(source: Schema, depth = 0): Value {
        const node = resolve(source);
        if (node.const !== undefined) return node.const;
        if (depth >= 24) return null;
        if (node.cellOf) return { ref: initial(node.cellOf, depth + 1) };
        if (node.sliceBits !== undefined) return { $slice: '' };
        if (node['x-tlb-type']?.startsWith('bits')) return { $bits: '' };
        if (node.oneOf?.length) return initial(node.oneOf[0], depth + 1);
        if (node['x-tlb-type'] === 'Cell') return { $cell: Cell.EMPTY.toBoc().toString('base64') };
        if (node.properties) {
            return Object.fromEntries(
                Object.entries(node.properties)
                    .filter(([key, child]) => child.const !== undefined || node.required?.includes(key))
                    .map(([key, child]) => [key, initial(child, depth + 1)]),
            );
        }
        if (node.type === 'object') return {};
        if (node.type === 'array') return [];
        if (node.type === 'boolean') return false;
        if (node.type === 'integer') return node.decimalString ? '0' : Math.max(0, node.minimum ?? 0);
        if (node['x-tlb-type'] === 'bigint' || node.pattern === '^-?[0-9]+$') return '0';
        return node.type === 'null' ? null : '';
    }

    function draw() {
        host.replaceChildren(
            field(
                schema,
                data,
                'Data',
                (next, rebuild) => {
                    data = next;
                    const raw = next === undefined ? '' : serialize(next);
                    let text = raw;
                    try {
                        text = JSON.stringify(JSON.parse(raw), null, 2);
                    } catch {
                        // A JSON field may still contain an unfinished value.
                    }
                    update(text);
                    if (rebuild) draw();
                },
                0,
            ),
        );
    }
    draw();
}
