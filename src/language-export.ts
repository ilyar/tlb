// The local runtime uses this same graph for TypeScript and Draft-07 exports.
import {
    resolveTypeGraph,
    type ResolvedField,
    type ResolvedFieldType,
    type ResolvedType,
    type ResolvedVariant,
} from '@ton-community/tlb-runtime/dist/type-graph';
import type { TLBRuntime, TypeExportOptions } from '@ton-community/tlb-runtime';

export type Language = 'swift' | 'func' | 'python' | 'go' | 'kotlin';

const reservedTypes: Record<Language, string> = {
    swift: 'Any Self Bool Int64 UInt64 UInt8 String',
    func: '',
    python: 'Literal NotRequired TypedDict Union None True False',
    go: '',
    kotlin: 'Any Array Boolean ByteArray Int List Long Map String',
};

const goInitialisms = new Set(
    'ACL API ASCII CPU CSS DNS EOF GUID HTML HTTP HTTPS ID IP JSON QPS RAM RPC SLA SMTP SQL SSH TCP TLS TTL UDP UI UID URI URL UTF8 UUID VM XML XMPP XSRF XSS'.split(
        ' ',
    ),
);
const kotlinKeywords = new Set(
    'as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while'.split(
        ' ',
    ),
);

function words(value: string): string[] {
    return (
        value
            .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
            .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
            .match(/[a-zA-Z0-9]+/g) ?? []
    );
}

function identifier(parts: string[], language: Language, field = false): string {
    const name = parts
        .map((word, index) => {
            const lower = word.toLowerCase();
            if (field && index === 0 && language !== 'go') return lower;
            if (language === 'go' && goInitialisms.has(word.toUpperCase())) return word.toUpperCase();
            if (language === 'python' && word === word.toUpperCase()) return word;
            if (language === 'kotlin' && word.length === 2 && word === word.toUpperCase()) return word;
            return capitalized(lower);
        })
        .join('');
    const prefix = field && language !== 'go' ? 'field' : field ? 'Field' : 'Type';
    return !name || /^\d/.test(name) ? prefix + name : name;
}

function allocate(used: Set<string>, base: string) {
    let name = base;
    for (let suffix = 2; used.has(name); suffix++) name = base + suffix;
    used.add(name);
    return name;
}

function capitalized(s: string) {
    return s.charAt(0).toUpperCase() + s.slice(1);
}

function nullable(language: Language, type: string) {
    if (language === 'python') return type + ' | None';
    if (language === 'go') return type.startsWith('*') ? type : '*' + type;
    return type.endsWith('?') ? type : type + '?';
}

export function exportModel<T>(runtime: TLBRuntime<T>, language: Language, options: TypeExportOptions) {
    const graph = resolveTypeGraph(runtime.getTypes(), runtime.lastTypeName, options, runtime.config.autoText);
    const blocks: string[] = [];
    const names = new Map<string, string>();
    const used = new Set(reservedTypes[language].split(' '));
    const imports = new Set<string>();

    if (language === 'func') {
        blocks.push(';; See https://docs.ton.org/tolk/from-func/tolk-vs-func');
        for (const type of graph.types.values()) {
            const constructors = runtime.getTypes().get(type.tlbName.split(' ')[0])?.constructors;
            for (const variant of type.variants) {
                const ctor = constructors?.find((c) => c.declaration === variant.declaration);
                const lines = [';; ' + variant.declaration];
                if (ctor?.tag.bitLen) {
                    const stem = words(type.name + '_' + variant.constructorName)
                        .join('_')
                        .toLowerCase();
                    const name = allocate(used, 'tag_' + stem);
                    lines.push(`const int ${name} = ${BigInt(ctor.tag.binary)};  ;; ${ctor.tag.bitLen} bits`);
                }
                blocks.push(lines.join('\n'));
            }
        }
        return blocks.join('\n\n') + '\n';
    }

    function typeName(name: string) {
        return allocate(used, identifier(words(name), language));
    }
    for (const t of graph.types.values()) names.set(t.name, typeName(t.name));

    function modelField(t: ResolvedFieldType, owner: string): string {
        const py = language === 'python',
            go = language === 'go';
        if (language === 'swift') {
            switch (t.kind) {
                case 'boolean':
                    return 'Bool';
                case 'number':
                    return (t.min ?? -1) >= 0 ? 'UInt64' : 'Int64';
                case 'bigint':
                    return t.bitWidth && t.bitWidth <= 64 ? (t.signed ? 'Int64' : 'UInt64') : 'String';
                case 'cell':
                    return '[UInt8]';
                case 'array':
                    return `[${modelField(t.item, owner)}]`;
                case 'tuple':
                    return '[Any]';
                case 'dictionary':
                    return `[String: ${modelField(t.value, owner)}]`;
                case 'bits':
                    return t.bitLength === 1 ? 'Bool' : t.bitLength === undefined ? 'Any' : 'String';
            }
        }
        switch (t.kind) {
            case 'ref':
                return (go && graph.types.get(t.target)?.variants.length === 1 ? '*' : '') + names.get(t.target)!;
            case 'boolean':
                return py || go ? 'bool' : 'Boolean';
            case 'number':
                return py ? 'int' : go ? 'int64' : 'Long';
            case 'bigint':
                if (go) imports.add('"math/big"');
                return py ? 'int' : go ? '*big.Int' : 'java.math.BigInteger';
            case 'bits':
                if (t.bitLength === 1) return modelField({ kind: 'boolean' }, owner);
                if (t.bitLength === undefined) return py ? 'bool | str' : go ? 'any' : 'Any';
                return py ? 'str' : go ? 'string' : 'String';
            case 'snake':
            case 'string':
                return py ? 'str' : go ? 'string' : 'String';
            case 'address':
                return nullable(language, py ? 'str' : go ? 'string' : 'String');
            case 'cell':
                return py ? 'bytes' : go ? '[]byte' : 'ByteArray';
            case 'nullable':
                return nullable(language, modelField(t.inner, owner));
            case 'array':
            case 'tuple': {
                const item = t.kind === 'array' ? modelField(t.item, owner) : modelField({ kind: 'unknown' }, owner);
                return py ? `list[${item}]` : go ? '[]' + item : `List<${item}>`;
            }
            case 'dictionary': {
                const value = modelField(t.value, owner);
                return py ? `dict[int, ${value}]` : go ? 'map[string]' + value : `Map<java.math.BigInteger, ${value}>`;
            }
            case 'object': {
                const name = typeName(owner + 'Fields');
                record(name, t.fields);
                return name;
            }
            case 'unknown':
                return py ? 'object' : go ? 'any' : 'Any?';
        }
    }

    function swiftField(field: ResolvedField, owner: string): string {
        const type = modelField(field.type, owner + capitalized(field.name));
        return field.optional ? nullable('swift', type) : type;
    }

    function record(name: string, fields: ResolvedField[], variant?: ResolvedVariant, parent?: string, owner = name) {
        const usedFields = new Set<string>(
            variant && language === 'go' ? ['Kind'] : variant && language === 'kotlin' ? ['kind'] : [],
        );
        const lines = fields.map((f) => {
            const fieldName = allocate(usedFields, identifier(words(f.name), language, true));
            if (language === 'swift') return `    let \`${fieldName}\`: ${swiftField(f, owner)}`;
            let type = modelField(f.type, name + capitalized(f.name));
            if (language === 'python')
                return `    ${JSON.stringify(f.name)}: ${f.optional ? 'NotRequired[' + JSON.stringify(type) + ']' : JSON.stringify(type)},`;
            if (f.optional) type = nullable(language, type);
            if (language === 'go')
                return `    ${fieldName} ${type} \`json:"${f.name}${f.optional ? ',omitempty' : ''}"\``;
            const property = kotlinKeywords.has(fieldName) ? '`' + fieldName + '`' : fieldName;
            const source = fieldName === f.name ? '' : `    // TLB field: ${f.name}\n`;
            return source + `    val ${property}: ${type}${f.optional ? ' = null' : ''}`;
        });
        if (language === 'swift') blocks.push(`struct ${name} {\n${lines.join('\n')}\n}`);
        else if (language === 'python') {
            if (variant) lines.unshift(`    "kind": Literal[${JSON.stringify(variant.kind)}],`);
            blocks.push(`${name} = TypedDict("${name}", {\n${lines.join('\n')}\n})`);
        } else if (language === 'go') {
            if (variant) lines.unshift('    Kind string `json:"kind"` // ' + variant.kind);
            blocks.push(
                `type ${name} struct {\n${lines.join('\n')}\n}` + (parent ? `\nfunc (*${name}) is${parent}() {}` : ''),
            );
        } else {
            const body = variant
                ? ` {\n    ${parent ? 'override ' : ''}val kind: String get() = "${variant.kind}"\n}`
                : '';
            const head = lines.length ? `data class ${name}(\n${lines.join(',\n')}\n)` : `object ${name}`;
            blocks.push(head + (parent ? ' : ' + parent : '') + body);
        }
    }

    function render(t: ResolvedType) {
        const name = names.get(t.name)!;
        if (t.alias) {
            const value =
                language === 'python' && t.alias.kind === 'dictionary'
                    ? `dict[int, ${JSON.stringify(modelField(t.alias.value, name))}]`
                    : modelField(t.alias, name);
            blocks.push(
                language === 'go'
                    ? `type ${name} ${value}`
                    : language === 'python'
                      ? `${name} = ${value}`
                      : `typealias ${name} = ${value}`,
            );
            return;
        }
        if (language === 'swift') {
            const usedCases = new Set<string>();
            const cases = t.variants.map((variant) => {
                const label = allocate(usedCases, identifier(words(variant.constructorName), language, true));
                const usedLabels = new Set<string>();
                const fields = variant.fields.map((field) => {
                    const key = allocate(usedLabels, identifier(words(field.name), language, true));
                    return '`' + key + '`' + ': ' + swiftField(field, name);
                });
                return '    case `' + label + '`' + (fields.length ? '(' + fields.join(', ') + ')' : '');
            });
            blocks.push(`indirect enum ${name} {\n${cases.join('\n')}\n}`);
            return;
        }
        const union = t.variants.length > 1;
        if (union && language === 'go') blocks.push(`type ${name} interface { is${name}() }`);
        if (union && language === 'kotlin') blocks.push(`sealed interface ${name} { val kind: String }`);
        const variants = t.variants.map((v) => {
            const ctorWords = words(v.constructorName);
            const parentWords = words(t.name);
            const hasPrefix = parentWords.every((word, i) => word.toLowerCase() === ctorWords[i]?.toLowerCase());
            const variant = union ? typeName((hasPrefix ? ctorWords : [...parentWords, ...ctorWords]).join('_')) : name;
            record(variant, v.fields, v, union ? name : undefined);
            return variant;
        });
        if (union && language === 'python') blocks.push(`${name} = Union[${variants.join(', ')}]`);
    }
    for (const t of graph.types.values()) render(t);
    if (language === 'go')
        blocks.unshift('package models' + (imports.size ? '\n\nimport ' + [...imports].join('\n') : ''));
    if (language === 'python') blocks.unshift('from typing import Literal, NotRequired, TypedDict, Union');
    return blocks.join('\n\n') + '\n';
}
