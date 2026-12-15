import { readFileSync } from 'node:fs';

import { Resvg } from '@resvg/resvg-js';

const previews = new Map([
    ['/social/preview.png', 'public/social/preview.svg'],
    ['/social/tlbc.png', 'src/page/tlbc.svg'],
]);

function render(path) {
    const source = readFileSync(path, 'utf8');
    const canvas =
        path === 'public/social/preview.svg'
            ? `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600">
  <rect width="1200" height="600" fill="#faf9f6"/>
  <g transform="translate(0 2) scale(${1200 / 1808})">${source}</g>
</svg>`
            : source;
    return new Resvg(canvas).render().asPng();
}

export const socialPreviews = {
    name: 'social-previews',
    configureServer(server) {
        server.middlewares.use((req, res, next) => {
            const path = previews.get(req.url.split('?')[0]);
            if (!path) return next();
            res.setHeader('Content-Type', 'image/png');
            res.end(render(path));
        });
    },
    generateBundle() {
        for (const [url, path] of previews) {
            this.emitFile({ type: 'asset', fileName: url.slice(1), source: render(path) });
        }
    },
};
