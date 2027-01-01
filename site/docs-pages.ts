import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Marked, type Tokens } from 'marked';

/** A group in content/docs/nav.json. Each page is the name of a Markdown file without `.md`. */
interface NavGroup { readonly title: string; readonly pages: readonly string[] }
interface Heading { readonly id: string; readonly text: string; readonly depth: number }
interface DocPage { readonly slug: string; readonly title: string; readonly summary: string; readonly html: string; readonly headings: readonly Heading[]; readonly words: string }
export interface SearchEntry { readonly page: string; readonly title: string; readonly heading: string; readonly id: string; readonly text: string }

const escaped = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plain = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
/** Ids that the page itself uses, so no heading may take one. */
const PAGE_PARTS: ReadonlySet<string> = new Set(['search', 'results', 'content']);
const slugged = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function readPage(folder: string, slug: string, slugs: ReadonlySet<string>): DocPage {
  const source = readFileSync(join(folder, `${slug}.md`), 'utf8');
  const head = /^# (.+)\n+([^\n#][^\n]*)\n/.exec(source);
  if (!head?.[1] || !head[2]) throw new Error(`content/docs/${slug}.md must start with "# Title", an empty line and one summary line`);
  const headings: Heading[] = [];
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens);
        const text = plain(html);
        let id = slugged(text);
        while (PAGE_PARTS.has(id) || headings.some(heading => heading.id === id)) id += '-2';
        headings.push({ id, text, depth });
        return `<h${depth} id="${id}"><a href="#${id}">${html}</a></h${depth}>\n`;
      },
      link({ href, tokens }) {
        const text = this.parser.parseInline(tokens);
        if (/^(https?:|mailto:|#)/.test(href)) return `<a href="${escaped(href)}">${text}</a>`;
        const [page = '', anchor] = href.split('#');
        // A path from the root is a file in public/.
        if (page.startsWith('/') && existsSync(join(folder, '../../public', page))) return `<a href="../..${escaped(href)}">${text}</a>`;
        if (!slugs.has(page)) throw new Error(`content/docs/${slug}.md links to "${href}", and no page has that name`);
        return `<a href="../${page}/${anchor ? `#${anchor}` : ''}">${text}</a>`;
      },
      code({ text, lang }) {
        return `<div class="code"><pre tabindex="0"${lang ? ` data-language="${escaped(lang)}"` : ''}><code>${escaped(text)}</code></pre><button type="button" data-copy>Copy</button></div>\n`;
      },
      table(token) {
        const row = (cells: readonly Tokens.TableCell[], tag: 'th' | 'td'): string =>
          `<tr>${cells.map(cell => `<${tag}>${this.parser.parseInline(cell.tokens)}</${tag}>`).join('')}</tr>`;
        return `<div class="table" tabindex="0"><table><thead>${row(token.header, 'th')}</thead><tbody>${token.rows.map(cells => row(cells, 'td')).join('')}</tbody></table></div>\n`;
      }
    }
  });
  const html = marked.parse(source.slice(head[0].length), { async: false });
  return { slug, title: head[1].trim(), summary: head[2].trim(), html, headings, words: plain(html) };
}

/** Writes one web page for each Markdown file, and the search list. Returns the pages to build. */
export function writeDocs(root: string, site: string): Record<string, string> {
  const folder = join(root, 'content/docs');
  const nav = JSON.parse(readFileSync(join(folder, 'nav.json'), 'utf8')) as readonly NavGroup[];
  const order = nav.flatMap(group => group.pages);
  const slugs = new Set(order);
  const lost = readdirSync(folder).filter(name => name.endsWith('.md') && !slugs.has(name.slice(0, -3)));
  if (lost.length > 0) throw new Error(`Add to content/docs/nav.json: ${lost.join(', ')}`);
  const pages = new Map(order.map(slug => [slug, readPage(folder, slug, slugs)]));
  const inputs: Record<string, string> = { main: join(root, 'index.html') };

  const shell = (title: string, summary: string, up: string, current: string, body: string, aside: string): string => `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escaped(title)} | ${escaped(site)}</title>
    <meta name="description" content="${escaped(summary)}" />
    <link rel="icon" href="${up}favicon.svg" type="image/svg+xml" />
    <script type="module" src="/src/docs.ts"></script>
  </head>
  <body class="docs" data-up="${up}">
    <a class="skip" href="#content">Skip to the page</a>
    <header class="docs-bar">
      <a class="docs-home" href="${up}"><img src="${up}favicon.svg" alt="" width="24" height="24" />${escaped(site)}</a>
      <div class="docs-search"><label for="search">Search the docs</label><input id="search" type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="results" /><div id="results" role="listbox" hidden></div></div>
    </header>
    <div class="docs-body">
      <details class="docs-nav" open><summary>All pages</summary><nav aria-label="Documentation">${nav.map(group =>
        `<h2>${escaped(group.title)}</h2><ul>${group.pages.map(slug => `<li><a href="${up}docs/${slug}/"${slug === current ? ' aria-current="page"' : ''}>${escaped(pages.get(slug)?.title ?? slug)}</a></li>`).join('')}</ul>`).join('')}</nav></details>
      <main id="content"><h1>${escaped(title)}</h1><p class="summary">${escaped(summary)}</p>${body}</main>
      ${aside}
    </div>
  </body>
</html>
`;

  const save = (slug: string, html: string): void => {
    const target = join(root, 'docs', slug);
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, 'index.html'), html);
    inputs[slug ? `docs-${slug}` : 'docs'] = join(target, 'index.html');
  };
  rmSync(join(root, 'docs'), { recursive: true, force: true });
  order.forEach((slug, index) => {
    const page = pages.get(slug);
    if (!page) return;
    const step = (to: DocPage | undefined, label: string): string => to ? `<a href="../${to.slug}/"><span>${label}</span>${escaped(to.title)}</a>` : '<span></span>';
    const sections = page.headings.filter(heading => heading.depth === 2);
    const aside = sections.length > 1 ? `<aside><h2>On this page</h2><ul>${sections.map(heading => `<li><a href="#${heading.id}">${escaped(heading.text)}</a></li>`).join('')}</ul></aside>` : '';
    save(slug, shell(page.title, page.summary, '../../', slug,
      `${page.html}<nav class="docs-step" aria-label="Next and previous">${step(pages.get(order[index - 1] ?? ''), 'Previous')}${step(pages.get(order[index + 1] ?? ''), 'Next')}</nav>`, aside));
  });
  save('', shell('Documentation', `How to install, use and automate ${site}.`, '../', '', nav.map(group =>
    `<h2>${escaped(group.title)}</h2><dl class="docs-list">${group.pages.map(slug => {
      const page = pages.get(slug);
      return page ? `<div><dt><a href="${slug}/">${escaped(page.title)}</a></dt><dd>${escaped(page.summary)}</dd></div>` : '';
    }).join('')}</dl>`).join(''), ''));

  const entries: SearchEntry[] = [...pages.values()].flatMap(page => {
    const parts = page.html.split(/(?=<h[2-4] id=)/);
    return parts.map((part): SearchEntry => {
      const heading = page.headings.find(item => part.startsWith(`<h${item.depth} id="${item.id}"`));
      return { page: page.slug, title: page.title, heading: heading?.text ?? '', id: heading?.id ?? '', text: plain(part).slice(0, 2000) };
    });
  });
  mkdirSync(join(root, 'public/docs'), { recursive: true });
  writeFileSync(join(root, 'public/docs/search.json'), JSON.stringify(entries));
  return inputs;
}
