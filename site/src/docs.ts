import './fonts';
import './tokens.css';
import './base.css';
import './docs.css';
import type { SearchEntry } from '../docs-pages';
import { startCopy } from './copy';

startCopy();
const nav = document.querySelector<HTMLDetailsElement>('.docs-nav');
const narrow = matchMedia('(max-width: 900px)');
const fold = (): void => { if (nav) nav.open = !narrow.matches; };
narrow.addEventListener('change', fold);
fold();
nav?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });

const links = new Map([...document.querySelectorAll<HTMLAnchorElement>('aside a')].map(link => [link.hash.slice(1), link]));
if (links.size > 0) {
  const mark = (): void => {
    const heads = [...document.querySelectorAll<HTMLElement>('main h2[id]')];
    const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 4;
    const current = atEnd ? heads.at(-1) : heads.filter(head => head.getBoundingClientRect().top < 140).at(-1);
    for (const [id, link] of links) link.toggleAttribute('data-current', id === current?.id);
  };
  addEventListener('scroll', mark, { passive: true });
  mark();
}

const input = document.querySelector<HTMLInputElement>('#search');
const results = document.querySelector<HTMLElement>('#results');
if (input && results) {
  const up = document.body.dataset['up'] ?? '../';
  let entries: Promise<SearchEntry[]> | undefined;
  const load = (): Promise<SearchEntry[]> => entries ??= fetch(`${up}docs/search.json`).then(reply => {
    if (!reply.ok) throw new Error(`search list: ${reply.status}`);
    return reply.json() as Promise<SearchEntry[]>;
  });
  let chosen = 0;
  const options = (): HTMLAnchorElement[] => [...results.querySelectorAll('a')];
  const choose = (index: number): void => {
    const all = options();
    chosen = (index + all.length) % Math.max(1, all.length);
    all.forEach((option, at) => option.setAttribute('aria-selected', String(at === chosen)));
    all[chosen]?.scrollIntoView({ block: 'nearest' });
  };
  const close = (): void => { results.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  const search = async (): Promise<void> => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) { close(); return; }
    const scored = (await load()).map(entry => {
      const head = `${entry.title} ${entry.heading}`.toLowerCase();
      const text = entry.text.toLowerCase();
      const score = words.reduce((sum, word) => sum < 0 || !(head.includes(word) || text.includes(word)) ? -1 : sum + (head.includes(word) ? 5 : 1), 0);
      return { entry, score };
    }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 8);
    results.replaceChildren(...scored.map(({ entry }) => {
      const link = document.createElement('a');
      link.href = `${up}docs/${entry.page}/${entry.id ? `#${entry.id}` : ''}`;
      link.setAttribute('role', 'option');
      const title = document.createElement('strong');
      title.textContent = entry.heading || entry.title;
      const at = Math.max(0, entry.text.toLowerCase().indexOf(words[0] ?? '') - 30);
      const line = document.createElement('span');
      line.textContent = `${entry.title}: ${entry.text.slice(at, at + 110)}`;
      link.append(title, line);
      return link;
    }));
    if (scored.length === 0) results.textContent = `Nothing found for “${input.value}”.`;
    results.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    choose(0);
  };
  input.addEventListener('input', () => { search().catch(() => { results.hidden = false; results.textContent = 'Search could not load.'; }); });
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') { input.value = ''; close(); return; }
    if (results.hidden) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); choose(chosen + (event.key === 'ArrowDown' ? 1 : -1)); }
    if (event.key === 'Enter') options()[chosen]?.click();
  });
  addEventListener('keydown', event => {
    if (event.key === '/' && !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) { event.preventDefault(); input.focus(); }
  });
  document.addEventListener('pointerdown', event => { if (event.target instanceof Node && !results.parentElement?.contains(event.target)) close(); });
}
