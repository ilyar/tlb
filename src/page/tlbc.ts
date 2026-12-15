import { bindCopy, setupCopyButtons } from '../copy-button';

const command = document.querySelector('.install-command code')!;
setupCopyButtons();
bindCopy(
    'install',
    () => command.textContent ?? '',
    () => window.getSelection()?.selectAllChildren(command),
);
