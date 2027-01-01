/** Makes each `[data-copy]` button copy the code beside it. */
export function startCopy(): void {
  document.addEventListener('click', event => {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-copy]') : null;
    const code = button?.parentElement?.querySelector('code');
    if (!button || !code) return;
    const say = (text: string): void => { button.textContent = text; setTimeout(() => { button.textContent = 'Copy'; }, 1800); };
    navigator.clipboard.writeText(code.textContent.trim()).then(() => say('Copied'), () => {
      getSelection()?.selectAllChildren(code);
      say('Selected');
    });
  });
}
