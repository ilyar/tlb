import { mkdir, writeFile } from 'node:fs/promises';

const source = 'https://api.github.com/repos/ilyar/ilyar/contents/ilyar.svg?ref=main';
const url = new URL(source);
url.searchParams.set('build', String(Date.now()));
const headers = { Accept: 'application/vnd.github+json' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
const response = await fetch(url, {
    headers,
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
});
if (!response.ok) throw new Error(`Unable to download ilyar.svg: HTTP ${response.status}`);
const file = await response.json();
if (file.encoding !== 'base64' || typeof file.content !== 'string')
    throw new Error('Expected file content from ' + source);
const svg = Buffer.from(file.content, 'base64').toString('utf8');
if (!svg.trimStart().startsWith('<svg')) throw new Error('Expected an SVG from ' + source);
await mkdir(new URL('../public/', import.meta.url), { recursive: true });
await writeFile(new URL('../public/ilyar.svg', import.meta.url), svg);
process.stdout.write(`Installed ilyar.svg (${file.sha})\n`);
