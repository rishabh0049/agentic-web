/** A small accessible modal built with textContent only, so no value is ever parsed as HTML. */
export interface DialogButton {
  label: string;
  value: string;
  primary?: boolean;
}

export interface DialogContent {
  title: string;
  message: string;
  details?: [label: string, value: string][];
  technical?: string;
  buttons: DialogButton[];
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

/** Resolves to the chosen button's value, or "" when dismissed with Escape. */
export function openDialog(content: DialogContent): Promise<string> {
  const previous = document.activeElement;
  const dialog = element('dialog', undefined, 'errata-dialog');
  // Unique even though each script bundle has its own copy of this module.
  const titleId = `errata-dialog-${crypto.randomUUID()}`;
  dialog.setAttribute('aria-labelledby', titleId);
  const title = element('h2', content.title);
  title.id = titleId;
  // Focus starts on the title, which Enter cannot activate, so a stray key confirms nothing.
  title.tabIndex = -1;
  title.autofocus = true;
  dialog.append(title, element('p', content.message));
  if (content.details?.length) {
    const list = element('dl');
    for (const [label, value] of content.details) list.append(element('dt', label), element('dd', value));
    dialog.append(list);
  }
  if (content.technical) {
    const block = element('details');
    block.append(element('summary', 'Technical details'), element('pre', content.technical));
    dialog.append(block);
  }
  const bar = element('div', undefined, 'errata-dialog-actions');
  for (const button of content.buttons) {
    const node = element('button', button.label, button.primary ? 'button primary' : 'button');
    node.type = 'button';
    node.addEventListener('click', () => {
      dialog.close(button.value);
    });
    bar.append(node);
  }
  dialog.append(bar);
  document.body.append(dialog);
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (previous instanceof HTMLElement) previous.focus();
      resolve(dialog.returnValue);
    });
    dialog.showModal();
  });
}
