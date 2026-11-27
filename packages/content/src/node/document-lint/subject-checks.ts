import fs from 'node:fs';
import path from 'node:path';
import type { Finding, Subject } from './types';

function checkSubjectMetadata(subject: Subject): Finding[] {
  const jsonPath = path.join(subject.dir, 'materia.json');
  if (!fs.existsSync(jsonPath)) {
    return [{ severity: 'erro', message: 'materia.json ausente: a matéria não aparece no app' }];
  }
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as Record<string, unknown>;
  } catch (err) {
    return [{ severity: 'erro', message: `materia.json não é JSON válido: ${(err as Error).message}` }];
  }
  const findings: Finding[] = [];
  if (data.slug !== undefined && data.slug !== subject.slug) {
    findings.push({
      severity: 'erro',
      message: `materia.json: slug "${String(data.slug)}" difere da pasta "${subject.slug}"`,
    });
  }
  for (const field of ['name', 'description']) {
    if (!data[field]) findings.push({ severity: 'aviso', message: `materia.json sem "${field}"` });
  }
  return findings;
}

/** Groups file names by a key and returns the groups with more than one file. */
function duplicates(entries: { key: string; file: string }[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const { key, file } of entries) groups.set(key, [...(groups.get(key) ?? []), file]);
  return new Map([...groups].filter(([, files]) => files.length > 1));
}

function checkChapterOrder(subject: Subject): Finding[] {
  const chapters = subject.documents.filter((doc) => doc.kind === 'chapter');
  const entries = chapters.map((doc) => {
    const inMateriaFolder = doc.absPath.includes(`${path.sep}resumos${path.sep}materia${path.sep}`);
    const type = String(
      doc.frontmatter.type ?? doc.frontmatter.studyType ?? (inMateriaFolder ? 'materia' : 'questoes'),
    );
    const order = String(doc.frontmatter.order ?? doc.frontmatter.chapter ?? 1);
    return { key: `${type}\u0000${order}`, file: path.basename(doc.absPath) };
  });
  return [...duplicates(entries)].map(([key, files]) => ({
    severity: 'aviso',
    message: `order ${key.split('\u0000')[1]} repetido em ${files.join(', ')} (ordem ambígua no sumário)`,
  }));
}

function checkQuestionIds(subject: Subject): Finding[] {
  const entries = subject.documents
    .filter((doc) => doc.kind === 'question' && doc.frontmatter.id)
    .map((doc) => ({ key: String(doc.frontmatter.id), file: path.basename(doc.absPath) }));
  return [...duplicates(entries)].map(([id, files]) => ({
    severity: 'erro',
    message: `id de questão "${id}" repetido em ${files.join(', ')}`,
  }));
}

export function checkSubject(subject: Subject): Finding[] {
  return [...checkSubjectMetadata(subject), ...checkChapterOrder(subject), ...checkQuestionIds(subject)];
}
