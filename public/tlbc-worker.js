/* global self, importScripts, FS, callMain */
self.onmessage = ({ data: { schema, report } }) => {
    const diagnostics = [];
    self.Module = {
        noInitialRun: true,
        locateFile: (name) => new URL('tlbc/' + name, self.location.href).href,
        printErr: (line) => diagnostics.push(line),
        onAbort: (reason) => self.postMessage({ error: String(reason) }),
        onRuntimeInitialized() {
            try {
                FS.writeFile('schema.tlb', schema);
                if (report) {
                    const status = callMain(['-q', '-v', 'schema.tlb']);
                    const text = diagnostics.join('\n');
                    self.postMessage(status ? { error: text || 'tlbc exited with status ' + status } : { text });
                    return;
                }
                const status = callMain(['-o', 'schema-auto', '-n', 'schema::gen', '-z', 'schema.tlb']);
                if (status) throw new Error('tlbc exited with status ' + status);
                const files = {};
                for (const name of FS.readdir('.')
                    .filter((name) => name.startsWith('schema-auto.'))
                    .sort()) {
                    files[name] = FS.readFile(name, { encoding: 'utf8' });
                }
                if (!Object.keys(files).length) throw new Error('tlbc produced no C++ files');
                self.postMessage({ files });
            } catch (error) {
                self.postMessage({ error: [...diagnostics, String(error)].join('\n') });
            }
        },
    };
    importScripts('tlbc/tlbc.js');
};
