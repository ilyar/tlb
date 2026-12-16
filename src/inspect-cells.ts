import { Cell, CellType } from '@ton/core';

function count(n: number, word: string) {
    return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export function inspectCells(roots: Cell[]) {
    const indices = new Map<string, number>();
    const cells: Cell[] = [];
    function index(cell: Cell) {
        const hash = cell.hash().toString('hex');
        const known = indices.get(hash);
        if (known !== undefined) return known;
        const id = cells.length;
        indices.set(hash, id);
        cells.push(cell);
        return id;
    }

    const rootIds = roots.map(index);
    const rootSet = new Set(rootIds);
    const rows = [];
    for (const [id, cell] of cells.entries()) {
        const hash = cell.hash().toString('hex');
        const refs = cell.refs.map(index);
        const label = '#' + id + (rootSet.has(id) ? ' · Root' : '');
        const levels = [];
        for (let level = 0; level <= cell.level(); level++) {
            if (cell.mask.isSignificant(level))
                levels.push({ level, depth: cell.depth(level), hash: cell.hash(level).toString('hex') });
        }
        const info = [
            CellType[cell.type],
            count(cell.bits.length, 'bit'),
            count(refs.length, 'ref'),
            'depth ' + cell.depth(),
        ];
        if (cell.mask.value) info.push('mask ' + cell.mask.value.toString(2).padStart(3, '0'));
        rows.push({
            id,
            label,
            info: info.join(' · '),
            literal: `x{${cell.bits.toString()}}`,
            hash,
            refs,
            levels,
            exotic: cell.isExotic,
        });
    }
    const summary =
        count(cells.length, 'cell') +
        ' · ' +
        (roots.length === 1
            ? 'root: ' + count(roots[0].bits.length, 'bit') + ' · ' + count(roots[0].refs.length, 'ref')
            : count(roots.length, 'root'));
    return { rows, rootIds, summary };
}

export type CellInspection = ReturnType<typeof inspectCells>;

// Each reference consumes a cell on the Fift stack. A shared cell is built only once.
export function inspectionToFift({ rows, rootIds, summary }: CellInspection) {
    const uses = new Uint32Array(rows.length);
    for (const id of rootIds) uses[id]++;
    for (const { refs } of rows) for (const id of refs) uses[id]++;
    const emitted = new Set<number>();
    const lines = ['// ' + summary];
    const pending = rootIds.map((id) => ({ id, nesting: 0, close: false })).reverse();
    while (pending.length) {
        const { id, nesting, close } = pending.pop()!;
        const row = rows[id];
        const indent = '  '.repeat(Math.min(nesting, 8));
        const attach = nesting ? ' ref,' : '';
        if (close) {
            const save = uses[id] > 1 ? ' dup constant cell-' + id : '';
            lines.push(indent + (row.exotic ? 'b>spec' : 'b>') + save + attach);
        } else if (emitted.has(id)) {
            lines.push(indent + 'cell-' + id + attach);
        } else {
            emitted.add(id);
            lines.push(indent + '// ' + row.label + ' · ' + row.info);
            for (const { level, depth, hash } of row.levels) {
                lines.push(
                    indent +
                        '// ' +
                        (row.levels.length > 1 ? `level ${level} · depth ${depth} · ` : '') +
                        'hash ' +
                        hash,
                );
            }
            lines.push(indent + '<b ' + row.literal + ' s,');
            pending.push({ id, nesting, close: true });
            for (const ref of [...row.refs].reverse()) pending.push({ id: ref, nesting: nesting + 1, close: false });
        }
    }
    return lines.join('\n');
}
