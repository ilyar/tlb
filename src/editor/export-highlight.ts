import hljs from 'highlight.js/lib/core';
import cpp from 'highlight.js/lib/languages/cpp';
import go from 'highlight.js/lib/languages/go';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import python from 'highlight.js/lib/languages/python';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';

for (const [name, grammar] of Object.entries({ cpp, go, json, kotlin, python, swift, typescript })) {
    hljs.registerLanguage(name, grammar);
}

hljs.registerLanguage('func', (hl) => ({
    keywords: 'const int',
    contains: [hl.COMMENT(';;', '$'), hl.C_NUMBER_MODE],
}));

export function highlightExport(source: string, language: string) {
    return hljs.highlight(source, { language }).value;
}
