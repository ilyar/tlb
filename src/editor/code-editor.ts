import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { json } from '@codemirror/lang-json';
import {
    bracketMatching,
    codeFolding,
    ensureSyntaxTree,
    foldEffect,
    foldGutter,
    foldKeymap,
    HighlightStyle,
    LRLanguage,
    StreamLanguage,
    syntaxHighlighting,
    syntaxTree,
} from '@codemirror/language';
import { Annotation, Compartment, EditorState, Transaction } from '@codemirror/state';
import { Decoration, DecorationSet, EditorView, keymap, placeholder, ViewPlugin, ViewUpdate } from '@codemirror/view';
import { styleTags, tags } from '@lezer/highlight';

import { parser } from './tlb.grammar';

const tlb = LRLanguage.define({
    parser: parser.configure({
        props: [
            styleTags({
                Constructor: tags.definition(tags.function(tags.variableName)),
                Tag: tags.labelName,
                'ResultType! TypeName': tags.typeName,
                'FieldName!': tags.propertyName,
                Builtin: tags.standard(tags.typeName),
                Number: tags.number,
                'Operator "="': tags.operator,
                'LineComment BlockComment': tags.comment,
            }),
        ],
    }),
});

const tolk = StreamLanguage.define({
    startState: () => ({ comment: false }),
    token(stream, state) {
        if (state.comment || stream.match('/*')) {
            state.comment = !stream.skipTo('*/');
            if (state.comment) stream.skipToEnd();
            else stream.match('*/');
            return 'comment';
        }
        if (stream.match('//')) {
            stream.skipToEnd();
            return 'comment';
        }
        if (stream.match(/"(?:[^"\\]|\\.)*"/)) return 'string';
        if (stream.match(/(?:0x[\da-f]+|0b[01]+|\d+)/i)) return 'number';
        if (
            stream.match(/(?:type|struct|contract|tolk|fun|import|return|val|var|if|else|while|match|get|enum|const)\b/)
        )
            return 'keyword';
        if (stream.match(/(?:[A-Z]\w*|(?:u?int|bits)\d*|bool|slice|cell|builder|string|address|coins)\b/))
            return 'typeName';
        if (stream.match(/\w+(?=\s*:)/)) return 'propertyName';
        if (!stream.match(/\w+/)) stream.next();
        return null;
    },
});

const colors = HighlightStyle.define([
    { tag: tags.keyword, class: 'tok-constructor' },
    { tag: tags.propertyName, class: 'tok-key' },
    { tag: tags.typeName, class: 'tok-type' },
    { tag: tags.standard(tags.typeName), class: 'tok-builtin' },
    { tag: tags.definition(tags.function(tags.variableName)), class: 'tok-constructor' },
    { tag: tags.labelName, class: 'tok-tag' },
    { tag: [tags.number, tags.bool, tags.null], class: 'tok-number' },
    { tag: tags.string, class: 'tok-string' },
    { tag: tags.comment, class: 'tok-comment' },
    { tag: tags.operator, class: 'tok-operator' },
]);

function markJsonValues(view: EditorView) {
    const ranges: ReturnType<Decoration['range']>[] = [];
    const tree = syntaxTree(view.state);
    for (const { from, to } of view.visibleRanges) {
        tree.iterate({
            from,
            to,
            enter(ref) {
                if (ref.name !== 'String') return;
                const property = ref.node.parent;
                if (property?.name !== 'Property') return;
                const key = property.getChild('PropertyName');
                if (!key) return;
                const name = view.state.sliceDoc(key.from, key.to);
                if (name === '"kind"' || name === '"$bits"') {
                    const mark = Decoration.mark({ class: name === '"kind"' ? 'json-kind' : 'json-bits' });
                    ranges.push(mark.range(ref.from, ref.to));
                }
            },
        });
    }
    return Decoration.set(ranges, true);
}

const jsonValues = ViewPlugin.fromClass(
    class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
            this.decorations = markJsonValues(view);
        }
        update(update: ViewUpdate) {
            if (
                update.viewportChanged ||
                update.docChanged ||
                syntaxTree(update.state) !== syntaxTree(update.startState)
            ) {
                this.decorations = markJsonValues(update.view);
            }
        }
    },
    { decorations: (plugin) => plugin.decorations },
);

const external = Annotation.define<boolean>();

export class CodeEditor {
    private readonly view: EditorView;
    private readonly isAbi: boolean;
    private readonly language = new Compartment();
    private jsonMode = false;

    private updateLanguage(doc: string) {
        if (!this.isAbi) return;
        const jsonMode = doc.trimStart().startsWith('{');
        if (this.jsonMode === jsonMode) return;
        this.jsonMode = jsonMode;
        this.view.dispatch({ effects: this.language.reconfigure(jsonMode ? [json(), jsonValues] : tolk) });
    }

    constructor(id: 'data' | 'schema' | 'abi', change: (value: string) => void) {
        this.isAbi = id === 'abi';
        const host = document.querySelector<HTMLElement>(`#${id}-editor`)!;
        this.view = new EditorView({
            parent: host,
            extensions: [
                id === 'schema'
                    ? tlb
                    : id === 'abi'
                      ? [this.language.of(tolk), foldGutter()]
                      : [json(), foldGutter(), jsonValues],
                codeFolding({
                    placeholderDOM(view, unfold) {
                        const element = document.createElement('span');
                        element.className = 'cm-foldPlaceholder';
                        element.textContent = '…';
                        element.setAttribute('aria-label', view.state.phrase('folded code'));
                        element.title = view.state.phrase('unfold');
                        // Prevent text selection from swallowing the click in WebKit
                        element.onmousedown = (event) => event.preventDefault();
                        element.onclick = unfold;
                        return element;
                    },
                }),
                syntaxHighlighting(colors),
                history(),
                bracketMatching(),
                EditorView.lineWrapping,
                keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap]),
                placeholder(id === 'data' ? 'Data in JSON' : id === 'abi' ? 'Tolk source or ABI JSON' : 'TLB schema'),
                EditorState.tabSize.of(2),
                EditorView.contentAttributes.of({
                    id,
                    'aria-labelledby': id === 'abi' ? 'schema-label' : `${id}-label`,
                    'aria-describedby': `${id}-error`,
                    spellcheck: 'false',
                    autocapitalize: 'off',
                }),
            ],
            dispatchTransactions: (transactions, view) => {
                view.update(transactions);
                if (transactions.some((tr) => tr.docChanged && !tr.annotation(external))) {
                    this.updateLanguage(view.state.doc.toString());
                    change(view.state.doc.toString());
                }
            },
        });
    }

    get spareHeight() {
        return this.view.scrollDOM.clientHeight - Math.ceil(this.view.contentHeight);
    }

    selectAll() {
        this.view.focus();
        this.view.dispatch({ selection: { anchor: 0, head: this.view.state.doc.length } });
    }

    get value() {
        return this.view.state.doc.toString();
    }

    set value(doc: string) {
        if (this.value === doc) return;
        this.updateLanguage(doc);
        this.view.dispatch({
            changes: { from: 0, to: this.view.state.doc.length, insert: doc },
            selection: { anchor: 0 },
            annotations: [external.of(true), Transaction.addToHistory.of(false)],
        });
        if (!this.jsonMode) return;
        const state = this.view.state;
        const tree = ensureSyntaxTree(state, state.doc.length, 100);
        for (const property of tree?.topNode.getChild('Object')?.getChildren('Property') ?? []) {
            const key = property.getChild('PropertyName');
            const array = property.getChild('Array');
            if (!key || !array || state.sliceDoc(key.from, key.to) !== '"unique_types"') continue;
            if (array.to - array.from <= 2 || state.sliceDoc(array.to - 1, array.to) !== ']') return;
            this.view.dispatch({
                effects: foldEffect.of({ from: array.from + 1, to: array.to - 1 }),
                annotations: Transaction.addToHistory.of(false),
            });
            return;
        }
    }
}
