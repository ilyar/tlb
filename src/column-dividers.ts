export function setupColumnDividers() {
    const grid = document.querySelector<HTMLElement>('.fields-container')!;
    const dividers = [...grid.querySelectorAll<HTMLElement>('.column-divider')];
    const columns = ['schema', 'boc', 'data'];
    const widths = [30, 30, 40];
    const min = 24;

    function update() {
        columns.forEach((column, i) => grid.style.setProperty('--' + column + '-width', widths[i] + 'fr'));
        dividers.forEach((divider, i) => {
            divider.setAttribute('aria-valuemin', String(min));
            divider.setAttribute('aria-valuemax', String(Math.round(widths[i] + widths[i + 1] - min)));
            divider.setAttribute('aria-valuenow', String(Math.round(widths[i])));
            divider.setAttribute('aria-valuetext', Math.round(widths[i]) + '%');
        });
    }

    dividers.forEach((divider, i) => {
        function resize(width: number) {
            const total = widths[i] + widths[i + 1];
            widths[i] = Math.max(min, Math.min(total - min, width));
            widths[i + 1] = total - widths[i];
            update();
        }

        divider.onpointerdown = (event) => {
            if (event.button !== 0 || !event.isPrimary) return;
            const start = event.clientX;
            const width = widths[i];
            const available = grid.clientWidth - dividers.reduce((sum, item) => sum + item.offsetWidth, 0);
            divider.setPointerCapture(event.pointerId);
            divider.onpointermove = (move) => {
                if (move.pointerId === event.pointerId) resize(width + ((move.clientX - start) * 100) / available);
            };
        };
        divider.onlostpointercapture = () => (divider.onpointermove = null);
        divider.onkeydown = (event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            resize(widths[i] + (event.key === 'ArrowRight' ? 2 : -2));
        };
    });
    update();
}
