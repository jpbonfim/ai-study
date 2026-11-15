/**
 * `<Derivation title="...">...</Derivation>`: a derivation or proof the reader may skip.
 *
 * Each tag must sit on its own line. The block becomes a native `<details>` element, collapsed by
 * default. It is expanded before math and markdown run, so the title and the content keep KaTeX
 * and markdown, and authors need no blank lines around the tags.
 */

export const DEFAULT_DERIVATION_TITLE = 'Dedução';

/** Attribute values are quoted and may contain `>` (e.g. a title with `$x > 0$`). */
export const DERIVATION_OPEN_LINE = /^[ \t]*<Derivation\b((?:[^>"']|"[^"]*"|'[^']*')*)>[ \t]*$/gm;
export const DERIVATION_CLOSE_LINE = /^[ \t]*<\/Derivation>[ \t]*$/gm;

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Escapes the title for HTML except inside `$...$`, which KaTeX renders later from the raw text. */
function escapeTitle(title: string): string {
  return title
    .split(/(\$[^$\n]+?\$)/g)
    .map((part, i) => (i % 2 === 1 ? part : escapeHtml(part)))
    .join('');
}

export function derivationTitle(attrs: string): string | null {
  return attrs.match(/\btitle=(["'])([\s\S]*?)\1/)?.[2]?.trim() || null;
}

export function expandDerivations(text: string): string {
  return text
    .replace(DERIVATION_OPEN_LINE, (_, attrs: string) => {
      const title = escapeTitle(derivationTitle(attrs) ?? DEFAULT_DERIVATION_TITLE);
      return `\n\n<details class="derivation"><summary class="derivation-title">${title}</summary>\n<div class="derivation-content">\n\n`;
    })
    .replace(DERIVATION_CLOSE_LINE, '\n\n</div>\n</details>\n\n');
}
