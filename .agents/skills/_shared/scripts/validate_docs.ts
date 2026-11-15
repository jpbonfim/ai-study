/**
 * validate_docs.ts — checks study documents the way the app reads and renders them.
 *
 * It reuses the app's own pipeline (`@ai-study/content`): the frontmatter schema of
 * `npm run validate:archive`, gray-matter and the KaTeX renderer. On top of that it checks what
 * breaks silently in the app: table-of-contents anchors, `<QuestionCard>` ids, image paths,
 * stray `$`, missing tags (the app silently assumes `teste-1`) and leftover images.
 *
 * Usage (from the repository root):
 *   npx tsx .agents/skills/_shared/scripts/validate_docs.ts <file|dir>... [--quiet]
 *
 * Exit code 1 when any error is found; warnings alone exit 0.
 */
import fs from 'node:fs';
import path from 'node:path';
import { renderMarkdown } from '@ai-study/content';
import { parseDocument, validateArchive } from '@ai-study/content/node';

// ─── Types ────────────────────────────────────────────────────────────────────

type Severity = 'erro' | 'aviso';
type DocumentKind = 'chapter' | 'question';

interface Finding {
  severity: Severity;
  message: string;
  line?: number;
}

interface StudyDocument {
  absPath: string;
  kind: DocumentKind;
  frontmatter: Record<string, unknown>;
  body: string;
  /** File line where the body starts (1-based), so body offsets map to editor lines. */
  bodyFirstLine: number;
}

/** A subject folder (`<archive>/<materia>/`) with every document it contains. */
interface Subject {
  dir: string;
  slug: string;
  documents: StudyDocument[];
}

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|svg)$/i;
const DOCUMENT_EXTENSIONS = /\.(md|mdx)$/i;
const KEBAB_CASE_FILE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+$/;
const MAX_IMAGE_BYTES = 1024 * 1024;
const MAX_IMAGE_WIDTH = 2000;

// ─── Loading ──────────────────────────────────────────────────────────────────

function listFiles(dir: string, accept: RegExp): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.')) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full, accept);
    return entry.isFile() && accept.test(entry.name) ? [full] : [];
  });
}

/** `<archive>/<materia>/resumos/...` or `.../questoes/...` → subject dir and document kind. */
function locate(absPath: string): { subjectDir: string; kind: DocumentKind } | null {
  const parts = absPath.split(path.sep);
  for (let i = parts.length - 2; i > 0; i--) {
    const kind = parts[i] === 'resumos' ? 'chapter' : parts[i] === 'questoes' ? 'question' : null;
    if (kind) return { subjectDir: parts.slice(0, i).join(path.sep), kind };
  }
  return null;
}

function loadDocument(absPath: string, kind: DocumentKind): StudyDocument | null {
  const raw = fs.readFileSync(absPath, 'utf8');
  try {
    const { frontmatter, body } = parseDocument(raw);
    const bodyStart = raw.lastIndexOf(body);
    const bodyFirstLine = bodyStart >= 0 ? raw.slice(0, bodyStart).split('\n').length : 1;
    return { absPath, kind, frontmatter, body, bodyFirstLine };
  } catch {
    return null; // reported by the frontmatter schema check
  }
}

function loadSubject(dir: string): Subject {
  const documents: StudyDocument[] = [];
  for (const folder of ['resumos', 'questoes'] as const) {
    const folderPath = path.join(dir, folder);
    if (!fs.existsSync(folderPath)) continue;
    for (const file of listFiles(folderPath, DOCUMENT_EXTENSIONS)) {
      const doc = loadDocument(file, folder === 'resumos' ? 'chapter' : 'question');
      if (doc) documents.push(doc);
    }
  }
  return { dir, slug: path.basename(dir), documents };
}

// ─── Text helpers ─────────────────────────────────────────────────────────────

/** Blanks out fenced and inline code (keeping newlines) so `$` and tags inside code are ignored. */
function maskCode(body: string): string {
  const blank = (match: string) => match.replace(/[^\n]/g, ' ');
  return body
    .replace(/(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n[ \t]*\2(?=\n|$)/g, blank)
    .replace(/(`+)[\s\S]*?\1/g, blank)
    .replace(/<!--[\s\S]*?-->|\{\/\*[\s\S]*?\*\/\}/g, blank);
}

function lineAt(doc: StudyDocument, offset: number): number {
  return doc.bodyFirstLine + doc.body.slice(0, offset).split('\n').length - 1;
}

function decodeHtml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

interface MathSegment {
  tex: string;
  offset: number;
}

/** Same delimiters as the renderer: `$$...$$` (multi-line) first, then single-line `$...$`. */
function findMath(masked: string): { segments: MathSegment[]; rest: string } {
  const segments: MathSegment[] = [];
  let rest = masked.replace(/\$\$([\s\S]+?)\$\$/g, (match, tex: string, offset: number) => {
    segments.push({ tex, offset });
    return ' '.repeat(match.length);
  });
  rest = rest.replace(/(?<!\\)\$([^$\n]+?)(?<!\\)\$/g, (match, tex: string, offset: number) => {
    segments.push({ tex, offset });
    return ' '.repeat(match.length);
  });
  return { segments, rest };
}

// ─── Checks ───────────────────────────────────────────────────────────────────

/**
 * Renders a body with the app's markdown pipeline. KaTeX logs its non-strict-LaTeX notices with
 * console.warn; they are muted here because the accent check below reports them with line numbers.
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

function checkMath(doc: StudyDocument, masked: string): Finding[] {
  const findings: Finding[] = [];
  const { segments, rest } = findMath(masked);

  for (const match of rest.matchAll(/(?<!\\)\$/g)) {
    findings.push({
      severity: 'erro',
      line: lineAt(doc, match.index ?? 0),
      message: 'cifrão sem par: a fórmula aparecerá como texto cru (feche o $ ou escape um cifrão literal com \\$)',
    });
  }

  const textCommands = /\\(?:text|textbf|textit|mathrm|operatorname|mbox)\s*\{[^{}]*\}/g;
  for (const { tex, offset } of segments) {
    const accented = tex.replace(textCommands, '').match(/[À-ÖØ-öø-ÿ]/);
    if (accented) {
      findings.push({
        severity: 'aviso',
        line: lineAt(doc, offset),
        message: `letra acentuada "${accented[0]}" fora de \\text{} na fórmula ${JSON.stringify(tex.trim().slice(0, 50))}: use \\text{...}`,
      });
    }
  }

  // KaTeX parse errors, using the app's renderer. It does not throw: it emits `katex-error` spans.
  const html = renderSilently(doc.body);
  for (const match of html.matchAll(/<span class="katex-error" title="([^"]*)"[^>]*>([\s\S]*?)<\/span>/g)) {
    const tex = decodeHtml(match[2] ?? '');
    const offset = doc.body.indexOf(tex.trim());
    findings.push({
      severity: 'erro',
      ...(offset >= 0 ? { line: lineAt(doc, offset) } : {}),
      message: `KaTeX não renderiza ${JSON.stringify(tex.trim().slice(0, 60))}: ${decodeHtml(match[1] ?? '').replace(/^ParseError: KaTeX parse error: /, '')}`,
    });
  }
  return findings;
}

function checkMdxSyntax(doc: StudyDocument, masked: string): Finding[] {
  return [...masked.matchAll(/^(?:import|export)\s+[\w{*]/gm)].map((match) => ({
    severity: 'erro' as const,
    line: lineAt(doc, match.index ?? 0),
    message: 'import/export de MDX não é suportado pelo renderizador e aparecerá como texto',
  }));
}

function checkCommonFrontmatter(doc: StudyDocument, subject: Subject): Finding[] {
  const findings: Finding[] = [];
  const { tags, tag, materia } = doc.frontmatter;
  const hasTags = (Array.isArray(tags) && tags.length > 0) || (typeof tags === 'string' && tags !== '') || !!tag;
  if (!hasTags) {
    findings.push({ severity: 'erro', message: 'campo tags ausente: o app assumiria a tag "teste-1"' });
  }
  if (materia !== undefined && materia !== subject.slug) {
    findings.push({ severity: 'erro', message: `materia: "${String(materia)}" difere da pasta "${subject.slug}"` });
  }
  return findings;
}

function questionIds(subject: Subject): Set<string> {
  return new Set(
    subject.documents
      .filter((doc) => doc.kind === 'question')
      .map((doc) => String(doc.frontmatter.id ?? path.basename(doc.absPath).replace(DOCUMENT_EXTENSIONS, ''))),
  );
}

function checkChapterStructure(doc: StudyDocument, masked: string, subject: Subject): Finding[] {
  const findings: Finding[] = [];
  const sections = Array.isArray(doc.frontmatter.sections)
    ? (doc.frontmatter.sections as { id?: unknown; title?: unknown }[])
    : [];
  const sectionIds = sections.map((section) => String(section.id ?? ''));
  const anchors = [...masked.matchAll(/<(?:div|span|a)\s+id=["']([^"']+)["']/g)].map((m) => ({
    id: m[1] ?? '',
    offset: m.index ?? 0,
  }));
  const anchorIds = new Set(anchors.map((anchor) => anchor.id));

  if (sections.length === 0) {
    findings.push({ severity: 'aviso', message: 'sections vazio: o capítulo ficará sem sumário de seções' });
  }
  for (const id of new Set(sectionIds.filter((id, i) => sectionIds.indexOf(id) !== i))) {
    findings.push({ severity: 'erro', message: `id de seção duplicado: "${id}"` });
  }
  for (const id of sectionIds) {
    if (!anchorIds.has(id)) {
      findings.push({
        severity: 'erro',
        message: `seção "${id}" não tem âncora no texto: o sumário apontaria para nada (falta <div id="${id}"></div>)`,
      });
    }
  }
  for (const anchor of anchors) {
    if (!sectionIds.includes(anchor.id)) {
      findings.push({
        severity: 'aviso',
        line: lineAt(doc, anchor.offset),
        message: `âncora "${anchor.id}" não está em sections`,
      });
    }
  }
  const anchorOrder = anchors.map((a) => a.id).filter((id) => sectionIds.includes(id));
  const listedOrder = sectionIds.filter((id) => anchorIds.has(id));
  if (anchorOrder.join('\n') !== listedOrder.join('\n')) {
    findings.push({ severity: 'aviso', message: 'a ordem de sections difere da ordem das âncoras no texto' });
  }
  const headings = masked.match(/^## /gm)?.length ?? 0;
  if (sections.length > 0 && headings !== sections.length) {
    findings.push({
      severity: 'aviso',
      message: `${headings} títulos "## " para ${sections.length} entradas em sections: cada seção deve ter um "##"`,
    });
  }

  const knownQuestions = questionIds(subject);
  for (const match of masked.matchAll(/<[Qq]uestion[Cc]ard\s+id=["']([^"']+)["']/g)) {
    const id = (match[1] ?? '').trim();
    if (!knownQuestions.has(id)) {
      findings.push({
        severity: 'erro',
        line: lineAt(doc, match.index ?? 0),
        message: `QuestionCard "${id}" não existe em questoes/`,
      });
    }
  }
  const related = Array.isArray(doc.frontmatter.relatedQuestions) ? doc.frontmatter.relatedQuestions : [];
  for (const id of related.map(String).filter((id) => !knownQuestions.has(id))) {
    findings.push({ severity: 'erro', message: `relatedQuestions cita "${id}", que não existe em questoes/` });
  }
  return findings;
}

function checkQuestionStructure(masked: string): Finding[] {
  const findings: Finding[] = [];
  for (const section of ['Theory', 'Resolution']) {
    if (!new RegExp(`<${section}>`).test(masked)) {
      findings.push({ severity: 'erro', message: `seção <${section}> ausente` });
    } else if (!new RegExp(`</${section}>`).test(masked)) {
      findings.push({ severity: 'erro', message: `<${section}> aberto sem </${section}>` });
    }
  }
  return findings;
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

interface ImageRef {
  src: string;
  /** Alt text of body images; frontmatter images (questions) carry a caption instead. */
  alt?: string;
  offset?: number;
  /** `image`/`images` of a question: their existence is already checked by the frontmatter schema. */
  inFrontmatter: boolean;
}

function imageRefs(doc: StudyDocument, masked: string): ImageRef[] {
  const refs: ImageRef[] = [];
  for (const m of masked.matchAll(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
    refs.push({ src: m[2] ?? '', alt: m[1] ?? '', offset: m.index ?? 0, inFrontmatter: false });
  }
  for (const m of masked.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/g)) {
    const alt = m[0].match(/\balt=["']([^"']*)["']/)?.[1] ?? '';
    refs.push({ src: m[1] ?? '', alt, offset: m.index ?? 0, inFrontmatter: false });
  }
  const { image, images } = doc.frontmatter;
  if (typeof image === 'string') refs.push({ src: image, inFrontmatter: true });
  if (Array.isArray(images)) {
    for (const entry of images) {
      const src = typeof entry === 'string' ? entry : (entry as { src?: unknown })?.src;
      if (typeof src === 'string') refs.push({ src, inFrontmatter: true });
    }
  }
  return refs;
}

function checkImages(doc: StudyDocument, refs: ImageRef[]): Finding[] {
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

function checkSubject(subject: Subject): Finding[] {
  const findings: Finding[] = [];
  const jsonPath = path.join(subject.dir, 'materia.json');
  if (!fs.existsSync(jsonPath)) {
    findings.push({ severity: 'erro', message: 'materia.json ausente: a matéria não aparece no app' });
  } else {
    try {
      const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as Record<string, unknown>;
      if (data.slug !== undefined && data.slug !== subject.slug) {
        findings.push({
          severity: 'erro',
          message: `materia.json: slug "${String(data.slug)}" difere da pasta "${subject.slug}"`,
        });
      }
      for (const field of ['name', 'description']) {
        if (!data[field]) findings.push({ severity: 'aviso', message: `materia.json sem "${field}"` });
      }
    } catch (err) {
      findings.push({ severity: 'erro', message: `materia.json não é JSON válido: ${(err as Error).message}` });
    }
  }

  const byOrder = new Map<string, string[]>();
  for (const doc of subject.documents.filter((d) => d.kind === 'chapter')) {
    const type = String(
      doc.frontmatter.type ?? (doc.absPath.includes(`${path.sep}materia${path.sep}`) ? 'materia' : 'questoes'),
    );
    const key = `${type}:${String(doc.frontmatter.order ?? doc.frontmatter.chapter ?? 1)}`;
    byOrder.set(key, [...(byOrder.get(key) ?? []), path.basename(doc.absPath)]);
  }
  for (const [key, files] of byOrder) {
    if (files.length > 1) {
      findings.push({
        severity: 'aviso',
        message: `order ${key.split(':')[1]} repetido em ${files.join(', ')} (ordem ambígua no sumário)`,
      });
    }
  }

  const ids = new Map<string, string[]>();
  for (const doc of subject.documents.filter((d) => d.kind === 'question')) {
    const id = String(doc.frontmatter.id ?? '');
    ids.set(id, [...(ids.get(id) ?? []), path.basename(doc.absPath)]);
  }
  for (const [id, files] of ids) {
    if (id && files.length > 1)
      findings.push({ severity: 'erro', message: `id de questão "${id}" repetido em ${files.join(', ')}` });
  }
  return findings;
}

/** Images in a folder that no document of that folder references (usually extraction leftovers). */
function orphanImages(folder: string, subject: Subject): string[] {
  const referenced = new Set(
    subject.documents
      .filter((doc) => path.dirname(doc.absPath) === folder)
      .flatMap((doc) => imageRefs(doc, maskCode(doc.body)))
      .map((ref) => path.resolve(folder, ref.src)),
  );
  return fs
    .readdirSync(folder)
    .filter((name) => IMAGE_EXTENSIONS.test(name))
    .map((name) => path.join(folder, name))
    .filter((file) => !referenced.has(file));
}

function checkDocument(doc: StudyDocument, subject: Subject): Finding[] {
  const masked = maskCode(doc.body);
  return [
    ...checkCommonFrontmatter(doc, subject),
    ...(doc.kind === 'chapter' ? checkChapterStructure(doc, masked, subject) : checkQuestionStructure(masked)),
    ...checkMath(doc, masked),
    ...checkMdxSyntax(doc, masked),
    ...checkImages(doc, imageRefs(doc, masked)),
  ];
}

// ─── CLI ──────────────────────────────────────────────────────────────────────

function collectTargets(args: string[]): string[] {
  const files = new Set<string>();
  for (const arg of args) {
    const abs = path.resolve(arg);
    if (!fs.existsSync(abs)) throw new Error(`caminho não encontrado: ${arg}`);
    const found = fs.statSync(abs).isDirectory() ? listFiles(abs, DOCUMENT_EXTENSIONS) : [abs];
    for (const file of found) files.add(file);
  }
  return [...files].sort();
}

function printReport(label: string, findings: Finding[], quiet: boolean): void {
  if (findings.length === 0) {
    if (!quiet) console.log(`✓ ${label}`);
    return;
  }
  const hasErrors = findings.some((f) => f.severity === 'erro');
  console.log(`\n${hasErrors ? '✗' : '⚠'} ${label}`);
  const sorted = [...findings].sort(
    (a, b) => (a.severity === b.severity ? 0 : a.severity === 'erro' ? -1 : 1) || (a.line ?? 0) - (b.line ?? 0),
  );
  for (const f of sorted) {
    console.log(`  ${f.severity.toUpperCase()}${f.line ? ` L${f.line}` : ''}: ${f.message}`);
  }
}

function main(): number {
  const args = process.argv.slice(2);
  const quiet = args.includes('--quiet');
  const paths = args.filter((arg) => !arg.startsWith('--'));
  if (paths.length === 0) {
    console.error('Uso: npx tsx .agents/skills/_shared/scripts/validate_docs.ts <arquivo|pasta>... [--quiet]');
    return 2;
  }

  const targets = collectTargets(paths);
  const subjects = new Map<string, Subject>();
  const reports: { label: string; findings: Finding[] }[] = [];
  const cwd = process.cwd();

  for (const file of targets) {
    const located = locate(file);
    const label = path.relative(cwd, file);
    if (!located) {
      reports.push({
        label,
        findings: [
          { severity: 'erro', message: 'fora de <materia>/resumos/ ou <materia>/questoes/: o app não lê este arquivo' },
        ],
      });
      continue;
    }
    if (!subjects.has(located.subjectDir)) subjects.set(located.subjectDir, loadSubject(located.subjectDir));
  }

  for (const subject of subjects.values()) {
    const schemaIssues = validateArchive(subject.dir).issues;
    const targetsHere = targets.filter((file) => locate(file)?.subjectDir === subject.dir);
    reports.push({ label: `${path.relative(cwd, subject.dir)}/ (matéria)`, findings: checkSubject(subject) });

    for (const file of targetsHere) {
      const relInSubject = path.relative(subject.dir, file).split(path.sep).join('/');
      const schema: Finding[] = schemaIssues
        .filter((issue) => issue.file === relInSubject)
        .map((issue) => ({ severity: 'erro', message: `frontmatter: ${issue.message}` }));
      const doc = subject.documents.find((d) => d.absPath === file);
      reports.push({
        label: path.relative(cwd, file),
        findings: [...schema, ...(doc ? checkDocument(doc, subject) : [])],
      });
    }

    for (const folder of new Set(targetsHere.map((file) => path.dirname(file)))) {
      const orphans = orphanImages(folder, subject);
      if (orphans.length > 0) {
        reports.push({
          label: `${path.relative(cwd, folder)}/ (imagens)`,
          findings: orphans.map((file) => ({
            severity: 'aviso',
            message: `imagem não referenciada por nenhum documento da pasta: ${path.basename(file)} (sobra de extração? apague-a)`,
          })),
        });
      }
    }
  }

  for (const report of reports) printReport(report.label, report.findings, quiet);
  const all = reports.flatMap((r) => r.findings);
  const errors = all.filter((f) => f.severity === 'erro').length;
  console.log(
    `\n${'═'.repeat(60)}\n${targets.length} documento(s) | ${errors} erro(s) | ${all.length - errors} aviso(s)`,
  );
  return errors > 0 ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (err) {
  console.error(`Erro: ${(err as Error).message}`);
  process.exitCode = 2;
}
