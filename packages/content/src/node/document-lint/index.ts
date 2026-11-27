import fs from 'node:fs';
import path from 'node:path';
import { validateArchive } from '../archive-validation';
import { checkImages, findOrphanImages, imageRefs } from './image-checks';
import { checkMath } from './math-checks';
import {
  checkChapterStructure,
  checkCommonFrontmatter,
  checkDerivations,
  checkMdxSyntax,
  checkQuestionStructure,
  checkScaffoldLeftovers,
} from './structure-checks';
import { listDocuments, loadSubject, locateDocument } from './subject';
import { checkSubject } from './subject-checks';
import { maskCode } from './text';
import type { Finding, LintReport, StudyDocument, Subject } from './types';

export { SCAFFOLD_MARKER } from './structure-checks';
export type { Finding, LintReport, Severity } from './types';

/*
 * Lints study documents the way the app reads and renders them: the frontmatter schema of
 * `validateArchive`, KaTeX through the real markdown renderer, and what breaks silently in the app
 * (table-of-contents anchors, `<QuestionCard>` ids, image paths, stray `$`, missing tags, leftover
 * images, unfilled scaffolds). Errors break the page or its metadata; warnings degrade quality.
 */

function checkDocument(doc: StudyDocument, subject: Subject): Finding[] {
  const masked = maskCode(doc.body);
  return [
    ...checkCommonFrontmatter(doc, subject),
    ...checkScaffoldLeftovers(doc),
    ...(doc.kind === 'chapter' ? checkChapterStructure(doc, masked, subject) : checkQuestionStructure(masked)),
    ...checkMath(doc, masked),
    ...checkMdxSyntax(doc, masked),
    ...checkDerivations(doc, masked),
    ...checkImages(doc, imageRefs(doc, masked)),
  ];
}

/** Expands files and folders (recursively) into the sorted list of markdown documents they contain. */
export function collectDocuments(paths: string[]): string[] {
  const files = new Set<string>();
  for (const target of paths) {
    const abs = path.resolve(target);
    if (!fs.existsSync(abs)) throw new Error(`caminho não encontrado: ${target}`);
    for (const file of fs.statSync(abs).isDirectory() ? listDocuments(abs) : [abs]) files.add(file);
  }
  return [...files].sort();
}

/** Lints the given documents (absolute paths) plus the subjects and image folders they belong to. */
export function lintStudyDocuments(files: string[]): LintReport[] {
  const reports: LintReport[] = [];
  const filesBySubject = new Map<string, string[]>();

  for (const file of files) {
    const located = locateDocument(file);
    if (!located) {
      reports.push({
        scope: 'document',
        path: file,
        findings: [
          { severity: 'erro', message: 'fora de <materia>/resumos/ ou <materia>/questoes/: o app não lê este arquivo' },
        ],
      });
      continue;
    }
    filesBySubject.set(located.subjectDir, [...(filesBySubject.get(located.subjectDir) ?? []), file]);
  }

  for (const [subjectDir, subjectFiles] of filesBySubject) {
    const subject = loadSubject(subjectDir);
    const schemaIssues = validateArchive(subjectDir).issues;
    reports.push({ scope: 'subject', path: subjectDir, findings: checkSubject(subject) });

    for (const file of subjectFiles) {
      const relInSubject = path.relative(subjectDir, file).split(path.sep).join('/');
      const schema = schemaIssues
        .filter((issue) => issue.file === relInSubject)
        .map((issue): Finding => ({ severity: 'erro', message: `frontmatter: ${issue.message}` }));
      const doc = subject.documents.find((d) => d.absPath === file);
      reports.push({
        scope: 'document',
        path: file,
        findings: [...schema, ...(doc ? checkDocument(doc, subject) : [])],
      });
    }

    for (const folder of new Set(subjectFiles.map((file) => path.dirname(file)))) {
      const orphans = findOrphanImages(folder, subject);
      if (orphans.length === 0) continue;
      reports.push({
        scope: 'images',
        path: folder,
        findings: orphans.map((file) => ({
          severity: 'aviso',
          message: `imagem não referenciada por nenhum documento da pasta: ${path.basename(file)} (sobra de extração? apague-a)`,
        })),
      });
    }
  }
  return reports;
}
