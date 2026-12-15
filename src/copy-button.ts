const copyTimers = new WeakMap<HTMLButtonElement, number>();

function copyIcon(symbol: 'copy' | 'tick', size: number) {
    const label = document.createElement('span');
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS(icon.namespaceURI!, 'use');
    use.setAttribute('href', import.meta.env.BASE_URL + 'iconly.svg#' + symbol);
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('width', String(size));
    icon.setAttribute('height', String(size));
    icon.append(use);
    label.append(icon);
    return label;
}

export function setupCopyButtons() {
    for (const button of document.querySelectorAll<HTMLButtonElement>('.icon-share, .icon-copy')) {
        button.classList.add('copy-action');
        if (button.classList.contains('icon-copy')) button.append(copyIcon('copy', 16));
        const copied = copyIcon('tick', 14);
        copied.className = 'copied-label';
        copied.append('Copied');
        button.append(copied);
        const announcement = document.createElement('span');
        announcement.id = button.id + '-announcement';
        announcement.className = 'sr-only';
        announcement.setAttribute('aria-live', 'polite');
        button.after(announcement);
    }
}

export function resetCopied(button: HTMLButtonElement) {
    window.clearTimeout(copyTimers.get(button));
    copyTimers.delete(button);
    button.classList.remove('copied');
    document.getElementById(button.id + '-announcement')!.textContent = '';
}
export function showCopied(button: HTMLButtonElement, message: string) {
    resetCopied(button);
    button.classList.add('copied');
    document.getElementById(button.id + '-announcement')!.textContent = message;
    copyTimers.set(
        button,
        window.setTimeout(() => resetCopied(button), 2000),
    );
}
export function bindCopy(id: string, text: () => string, select: () => void) {
    const button = document.querySelector<HTMLButtonElement>('#copy-' + id)!;
    button.onclick = async () => {
        try {
            await navigator.clipboard.writeText(text());
            showCopied(button, 'Copied to clipboard');
        } catch {
            resetCopied(button);
            select();
            document.getElementById(button.id + '-announcement')!.textContent = 'Copy the selected text.';
        }
    };
}
