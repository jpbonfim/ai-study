import type { StudyDocument } from './types';

/**
 * Blanks out fenced code, inline code and comments, keeping every newline and offset, so `$`, tags
 * and image syntax inside them are ignored while line numbers stay valid.
 */
export function maskCode(body: string): string {
  const blank = (match: string) => match.replace(/[^\n]/g, ' ');
  return body
    .replace(/(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n[ \t]*\2(?=\n|$)/g, blank)
    .replace(/(`+)[\s\S]*?\1/g, blank)
    .replace(/<!--[\s\S]*?-->|\{\/\*[\s\S]*?\*\/\}/g, blank);
}

/** File line (1-based) of an offset in the document body. */
export function lineAt(doc: StudyDocument, offset: number): number {
  return doc.bodyFirstLine + doc.body.slice(0, offset).split('\n').length - 1;
}

/** File line (1-based) of an offset in the whole file. */
export function rawLineAt(doc: StudyDocument, offset: number): number {
  return doc.raw.slice(0, offset).split('\n').length;
}

export function decodeHtml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

export interface MathSegment {
  tex: string;
  offset: number;
}

/**
 * Finds math with the renderer's delimiters: `$$...$$` (multi-line) first, then single-line `$...$`.
 * `rest` is the text with every segment blanked out, so any `$` left in it is unpaired.
 */
export function findMath(masked: string): { segments: MathSegment[]; rest: string } {
  const segments: MathSegment[] = [];
  const take = (match: string, tex: string, offset: number) => {
    segments.push({ tex, offset });
    return ' '.repeat(match.length);
  };
  const rest = masked.replace(/\$\$([\s\S]+?)\$\$/g, take).replace(/(?<!\\)\$([^$\n]+?)(?<!\\)\$/g, take);
  return { segments, rest };
}
