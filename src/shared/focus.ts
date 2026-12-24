/**
 * A button that is disabled or replaced while work runs loses the keyboard. Call before the
 * work; call the returned function after it to put focus back nearby.
 */
export function keepFocus(): () => void {
  const opener = document.activeElement;
  if (!(opener instanceof HTMLElement) || opener === document.body) return () => undefined;
  const around: HTMLElement[] = [];
  for (let node: HTMLElement | null = opener; node && node !== document.body; node = node.parentElement) {
    around.push(node);
  }
  return () =>
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const near = around.find((node) => node.isConnected && !node.matches(':disabled'));
      const target =
        near === opener ? opener : near?.querySelector<HTMLElement>('button:not(:disabled), input, select');
      target?.focus({ preventScroll: true });
    });
}
