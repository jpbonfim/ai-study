import { renderMarkdown } from '../../render/markdown';
import { decodeHtml, findMath, lineAt } from './text';
import type { Finding, StudyDocument } from './types';

const TEXT_COMMANDS = /\\(?:text|textbf|textit|mathrm|operatorname|mbox)\s*\{[^{}]*\}/g;
const ACCENTED_LETTER = /[À-ÖØ-öø-ÿ]/;
const KATEX_ERROR = /<span class="katex-error" title="([^"]*)"[^>]*>([\s\S]*?)<\/span>/g;

/**
 * Renders a body with the app's markdown pipeline. KaTeX logs its non-strict-LaTeX notices with
 * console.warn; they are muted because the accent check reports them with line numbers.
 */
function renderSilently(body: string): string {
  const warn = console.warn;
  console.warn = () => undefined;
  try {
    return renderMarkdown(body, { resolveAssetUrl: (relativePath) => relativePath });
  } finally {
    console.warn = warn;
  }
}

export function checkMath(doc: StudyDocument, masked: string): Finding[] {
  const findings: Finding[] = [];
  const { segments, rest } = findMath(masked);

  for (const match of rest.matchAll(/(?<!\\)\$/g)) {
    findings.push({
      severity: 'erro',
      line: lineAt(doc, match.index),
      message: 'cifrão sem par: a fórmula aparecerá como texto cru (feche o $ ou escape um cifrão literal com \\$)',
    });
  }

  for (const { tex, offset } of segments) {
    const accented = tex.replace(TEXT_COMMANDS, '').match(ACCENTED_LETTER);
    if (accented) {
      findings.push({
        severity: 'aviso',
        line: lineAt(doc, offset),
        message: `letra acentuada "${accented[0]}" fora de \\text{} na fórmula ${JSON.stringify(tex.trim().slice(0, 50))}: use \\text{...}`,
      });
    }
  }

  // The renderer never throws on bad LaTeX: KaTeX emits a `katex-error` span with the parse error.
  for (const match of renderSilently(doc.body).matchAll(KATEX_ERROR)) {
    const tex = decodeHtml(match[2] ?? '').trim();
    const offset = doc.body.indexOf(tex);
    const reason = decodeHtml(match[1] ?? '').replace(/^ParseError: KaTeX parse error: /, '');
    findings.push({
      severity: 'erro',
      ...(offset >= 0 ? { line: lineAt(doc, offset) } : {}),
      message: `KaTeX não renderiza ${JSON.stringify(tex.slice(0, 60))}: ${reason}`,
    });
  }
  return findings;
}
