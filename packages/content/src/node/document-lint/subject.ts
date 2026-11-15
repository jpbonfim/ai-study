import fs from 'node:fs';
import path from 'node:path';
import { isMarkdownFile } from '../../model/normalize';
import { parseDocument } from '../parse-document';
import type { DocumentKind, StudyDocument, Subject } from './types';

export function listFiles(dir: string, accept: (name: string) => boolean): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.')) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full, accept);
    return entry.isFile() && accept(entry.name) ? [full] : [];
  });
}

export function listDocuments(dir: string): string[] {
  return listFiles(dir, isMarkdownFile);
}

/** `<archive>/<materia>/resumos/...` or `.../questoes/...` → subject folder and document kind. */
export function locateDocument(absPath: string): { subjectDir: string; kind: DocumentKind } | null {
  const parts = absPath.split(path.sep);
  for (let i = parts.length - 2; i > 0; i--) {
    const kind = parts[i] === 'resumos' ? 'chapter' : parts[i] === 'questoes' ? 'question' : null;
    if (kind) return { subjectDir: parts.slice(0, i).join(path.sep), kind };
  }
  return null;
}

/** Parses a document; null when its frontmatter is unreadable (the schema check reports that). */
export function loadDocument(absPath: string, kind: DocumentKind): StudyDocument | null {
  const raw = fs.readFileSync(absPath, 'utf8');
  try {
    const { frontmatter, body } = parseDocument(raw);
    const bodyStart = raw.lastIndexOf(body);
    const bodyFirstLine = bodyStart >= 0 ? raw.slice(0, bodyStart).split('\n').length : 1;
    return { absPath, kind, raw, frontmatter, body, bodyFirstLine };
  } catch {
    return null;
  }
}

export function loadSubject(dir: string): Subject {
  const documents: StudyDocument[] = [];
  for (const [folder, kind] of [
    ['resumos', 'chapter'],
    ['questoes', 'question'],
  ] as const) {
    const folderPath = path.join(dir, folder);
    if (!fs.existsSync(folderPath)) continue;
    for (const file of listDocuments(folderPath)) {
      const doc = loadDocument(file, kind);
      if (doc) documents.push(doc);
    }
  }
  return { dir, slug: path.basename(dir), documents };
}

export function questionIds(subject: Subject): Set<string> {
  return new Set(
    subject.documents
      .filter((doc) => doc.kind === 'question')
      .map((doc) => String(doc.frontmatter.id ?? path.basename(doc.absPath).replace(/\.(md|mdx)$/i, ''))),
  );
}
