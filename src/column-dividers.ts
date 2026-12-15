export function setupColumnDividers() {
    const grid = document.querySelector<HTMLElement>('.fields-container')!;
    const dividers = [...grid.querySelectorAll<HTMLElement>('.column-divider')];
    const panels = [...grid.querySelectorAll<HTMLElement>('.field-group')];
    const toggles = panels.map((panel) => panel.querySelector<HTMLButtonElement>('.column-toggle')!);
    const widths = [30, 30, 40];
    const min = 24;
    const expanded = (i: number) => !panels[i].classList.contains('collapsed');
    const next = (i: number) => panels.findIndex((_, j) => j > i && expanded(j));

    function update() {
        const open = panels.filter((_, i) => expanded(i));
        const total = widths.reduce((sum, width, i) => sum + (expanded(i) ? width : 0), 0);
        const percent = (width: number) => String(Math.round((100 * width) / total));
        toggles.forEach((button, i) => {
            const visible = expanded(i);
            const last = visible && open.length === 1;
            button.setAttribute('aria-disabled', String(last));
            button.setAttribute('aria-expanded', String(visible));
            const action = visible ? 'Collapse' : 'Expand';
            const move = 'Drag to swap columns or use Alt + Arrow keys';
            button.title = last ? move : action + ' ' + button.textContent + ' · ' + move;
            grid.style.setProperty('--column-' + i, visible ? widths[i] + 'fr' : '44px');
        });
        dividers.forEach((divider, i) => {
            const j = next(i);
            divider.setAttribute('aria-controls', panels[i].id);
            divider.setAttribute('aria-label', 'Resize ' + toggles[i].textContent + ' column');
            const enabled = expanded(i) && j !== -1;
            divider.setAttribute('aria-disabled', String(!enabled));
            if (!enabled) return;
            divider.setAttribute('aria-valuemin', percent(min));
            divider.setAttribute('aria-valuemax', percent(widths[i] + widths[j] - min));
            divider.setAttribute('aria-valuenow', percent(widths[i]));
            divider.setAttribute('aria-valuetext', percent(widths[i]) + '%');
        });
    }

    function swap(i: number, j: number) {
        if (!panels[j] || i === j) return;
        const marker = document.createComment('');
        panels[i].replaceWith(marker);
        panels[j].replaceWith(panels[i]);
        marker.replaceWith(panels[j]);
        [panels[i], panels[j]] = [panels[j], panels[i]];
        [toggles[i], toggles[j]] = [toggles[j], toggles[i]];
        [widths[i], widths[j]] = [widths[j], widths[i]];
        update();
        toggles[j].focus({ preventScroll: true });
    }

    toggles.forEach((button) => {
        let dragging = false;
        button.onclick = (event) => {
            if ((dragging && event.detail) || button.getAttribute('aria-disabled') === 'true') return;
            panels[toggles.indexOf(button)].classList.toggle('collapsed');
            update();
        };
        button.onkeydown = (event) => {
            if (!event.altKey || !event.key.startsWith('Arrow')) return;
            event.preventDefault();
            const i = toggles.indexOf(button);
            swap(i, i + (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1));
        };
        button.ondragstart = () => false;
        button.onpointerdown = (start) => {
            if (start.button !== 0 || !start.isPrimary) return;
            dragging = false;
            const i = toggles.indexOf(button);
            let target: HTMLElement | null = null;
            button.setPointerCapture(start.pointerId);
            button.onpointermove = (event) => {
                if (event.pointerId !== start.pointerId) return;
                if (!dragging && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 6) return;
                dragging = true;
                grid.classList.add('dragging');
                target?.classList.remove('drop-target');
                target =
                    document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('.field-group') ??
                    null;
                if (target !== panels[i]) target?.classList.add('drop-target');
            };
            const finish = () => {
                grid.classList.remove('dragging');
                target?.classList.remove('drop-target');
                button.onpointermove = button.onpointerup = button.onlostpointercapture = null;
            };
            button.onlostpointercapture = finish;
            button.onpointerup = (event) => {
                if (event.pointerId !== start.pointerId) return;
                finish();
                if (target) swap(i, panels.indexOf(target));
            };
        };
    });

    dividers.forEach((divider, i) => {
        function resize(width: number) {
            const j = next(i);
            if (!expanded(i) || j === -1) return;
            const total = widths[i] + widths[j];
            widths[i] = Math.max(min, Math.min(total - min, width));
            widths[j] = total - widths[i];
            update();
        }

        divider.onpointerdown = (event) => {
            if (event.button !== 0 || !event.isPrimary) return;
            const start = event.clientX;
            const width = widths[i];
            const scale = width / panels[i].getBoundingClientRect().width;
            divider.setPointerCapture(event.pointerId);
            divider.onpointermove = (move) => {
                if (move.pointerId === event.pointerId) resize(width + (move.clientX - start) * scale);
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
