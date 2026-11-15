import fs from 'node:fs';
import path from 'node:path';
import { lineAt, maskCode } from './text';
import type { Finding, StudyDocument, Subject } from './types';

const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg)$/i;
const KEBAB_CASE_FILE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+$/;
export const MAX_IMAGE_BYTES = 1024 * 1024;
export const MAX_IMAGE_WIDTH = 2000;

/** `![alt](src "title")`; like markdown, the alt text may contain balanced brackets (one level). */
const MARKDOWN_IMAGE = /!\[((?:[^[\]]|\[[^[\]]*\])*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;

export interface ImageRef {
  src: string;
  /** Alt text of body images; frontmatter images (questions) carry a caption instead. */
  alt?: string;
  offset?: number;
  /** `image`/`images` of a question: their existence is already checked by the frontmatter schema. */
  inFrontmatter: boolean;
}

export function imageRefs(doc: StudyDocument, masked: string): ImageRef[] {
  const refs: ImageRef[] = [];
  for (const m of masked.matchAll(MARKDOWN_IMAGE)) {
    refs.push({ src: m[2] ?? '', alt: m[1] ?? '', offset: m.index, inFrontmatter: false });
  }
  for (const m of masked.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/g)) {
    const alt = m[0].match(/\balt=["']([^"']*)["']/)?.[1] ?? '';
    refs.push({ src: m[1] ?? '', alt, offset: m.index, inFrontmatter: false });
  }
  const { image, images } = doc.frontmatter;
  if (typeof image === 'string') refs.push({ src: image, inFrontmatter: true });
  if (Array.isArray(images)) {
    for (const entry of images) {
      const src = typeof entry === 'string' ? entry : (entry as { src?: unknown } | null)?.src;
      if (typeof src === 'string') refs.push({ src, inFrontmatter: true });
    }
  }
  return refs;
}

/** Width of a PNG from its IHDR header; null for other formats. */
function pngWidth(file: string): number | null {
  const header = Buffer.alloc(24);
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, header, 0, 24, 0);
  } finally {
    fs.closeSync(fd);
  }
  return header.toString('ascii', 12, 16) === 'IHDR' ? header.readUInt32BE(16) : null;
}

export function checkImages(doc: StudyDocument, refs: ImageRef[]): Finding[] {
  const findings: Finding[] = [];
  for (const ref of refs) {
    if (/^https?:\/\//.test(ref.src)) continue;
    const at = ref.offset === undefined ? {} : { line: lineAt(doc, ref.offset) };
    if (!ref.src.startsWith('./')) {
      findings.push({
        severity: 'erro',
        ...at,
        message: `imagem "${ref.src}" deve usar caminho relativo "./<nome>" na mesma pasta do documento`,
      });
      continue;
    }
    const file = path.resolve(path.dirname(doc.absPath), ref.src);
    if (!fs.existsSync(file)) {
      if (!ref.inFrontmatter) findings.push({ severity: 'erro', ...at, message: `imagem não encontrada: ${ref.src}` });
      continue;
    }
    if (ref.alt !== undefined && ref.alt.trim() === '') {
      findings.push({
        severity: 'aviso',
        ...at,
        message: `imagem ${ref.src} sem texto alternativo (descreva a figura)`,
      });
    }
    if (!KEBAB_CASE_FILE.test(path.basename(file))) {
      findings.push({
        severity: 'aviso',
        ...at,
        message: `nome de imagem fora do padrão kebab-case: ${path.basename(file)}`,
      });
    }
    const bytes = fs.statSync(file).size;
    const width = pngWidth(file);
    if (bytes > MAX_IMAGE_BYTES || (width !== null && width > MAX_IMAGE_WIDTH)) {
      findings.push({
        severity: 'aviso',
        ...at,
        message: `imagem pesada: ${ref.src} (${Math.round(bytes / 1024)} KB${width ? `, ${width}px de largura` : ''})`,
      });
    }
  }
  return findings;
}

/** Images in a folder that no document of that folder references (usually extraction leftovers). */
export function findOrphanImages(folder: string, subject: Subject): string[] {
  const referenced = new Set(
    subject.documents
      .filter((doc) => path.dirname(doc.absPath) === folder)
      .flatMap((doc) => imageRefs(doc, maskCode(doc.body)))
      .map((ref) => path.resolve(folder, ref.src)),
  );
  return fs
    .readdirSync(folder)
    .filter((name) => IMAGE_FILE.test(name))
    .map((name) => path.join(folder, name))
    .filter((file) => fs.statSync(file).isFile() && !referenced.has(file));
}
