import { DERIVATION_CLOSE_LINE, DERIVATION_OPEN_LINE, derivationTitle } from '../../render/derivation';
import { questionIds } from './subject';
import { lineAt, rawLineAt } from './text';
import type { Finding, StudyDocument, Subject } from './types';

/** Placeholder written by the question scaffold (`extract_question.py scaffold`) in every field to fill. */
export const SCAFFOLD_MARKER = 'TODO-SCAFFOLD';

const QUESTION_CARD = /<[Qq]uestion[Cc]ard\s+id=["']([^"']+)["']/g;
/** Section ids end up in URLs (`#id`): plain ASCII kebab-case avoids encoding surprises. */
const SECTION_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ANCHOR = /<(?:div|span|a)\s+id=["']([^"']+)["']/g;

export function checkCommonFrontmatter(doc: StudyDocument, subject: Subject): Finding[] {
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

export function checkScaffoldLeftovers(doc: StudyDocument): Finding[] {
  return [...doc.raw.matchAll(new RegExp(SCAFFOLD_MARKER, 'g'))].map((match) => ({
    severity: 'erro' as const,
    line: rawLineAt(doc, match.index),
    message: `${SCAFFOLD_MARKER}: trecho do esqueleto ainda não preenchido`,
  }));
}

export function checkMdxSyntax(doc: StudyDocument, masked: string): Finding[] {
  return [...masked.matchAll(/^(?:import|export)\s+[\w{*]/gm)].map((match) => ({
    severity: 'erro' as const,
    line: lineAt(doc, match.index),
    message: 'import/export de MDX não é suportado pelo renderizador e aparecerá como texto',
  }));
}

function sectionIdsOf(doc: StudyDocument): string[] {
  const sections = doc.frontmatter.sections;
  return Array.isArray(sections) ? sections.map((section) => String((section as { id?: unknown })?.id ?? '')) : [];
}

function checkSectionAnchors(doc: StudyDocument, masked: string): Finding[] {
  const findings: Finding[] = [];
  const sectionIds = sectionIdsOf(doc);
  const anchors = [...masked.matchAll(ANCHOR)].map((m) => ({ id: m[1] ?? '', offset: m.index }));
  const anchorIds = new Set(anchors.map((anchor) => anchor.id));

  if (sectionIds.length === 0) {
    findings.push({ severity: 'aviso', message: 'sections vazio: o capítulo ficará sem sumário de seções' });
  }
  for (const id of sectionIds.filter((id) => !SECTION_ID.test(id))) {
    findings.push({
      severity: 'aviso',
      message: `id de seção "${id}" fora do padrão: use letras minúsculas sem acento, números e hífens (ex.: sec-1-2-routh)`,
    });
  }
  for (const id of new Set(sectionIds.filter((id, i) => sectionIds.indexOf(id) !== i))) {
    findings.push({ severity: 'erro', message: `id de seção duplicado: "${id}"` });
  }
  for (const id of sectionIds.filter((id) => !anchorIds.has(id))) {
    findings.push({
      severity: 'erro',
      message: `seção "${id}" não tem âncora no texto: o sumário apontaria para nada (falta <div id="${id}"></div>)`,
    });
  }
  for (const anchor of anchors.filter((anchor) => !sectionIds.includes(anchor.id))) {
    findings.push({
      severity: 'aviso',
      line: lineAt(doc, anchor.offset),
      message: `âncora "${anchor.id}" não está em sections`,
    });
  }
  const anchorOrder = anchors.map((anchor) => anchor.id).filter((id) => sectionIds.includes(id));
  const listedOrder = sectionIds.filter((id) => anchorIds.has(id));
  if (anchorOrder.join('\n') !== listedOrder.join('\n')) {
    findings.push({ severity: 'aviso', message: 'a ordem de sections difere da ordem das âncoras no texto' });
  }
  const headings = masked.match(/^## /gm)?.length ?? 0;
  if (sectionIds.length > 0 && headings !== sectionIds.length) {
    findings.push({
      severity: 'aviso',
      message: `${headings} títulos "## " para ${sectionIds.length} entradas em sections: cada seção deve ter um "##"`,
    });
  }
  return findings;
}

function checkQuestionReferences(doc: StudyDocument, masked: string, subject: Subject): Finding[] {
  const findings: Finding[] = [];
  const known = questionIds(subject);
  for (const match of masked.matchAll(QUESTION_CARD)) {
    const id = (match[1] ?? '').trim();
    if (!known.has(id)) {
      findings.push({
        severity: 'erro',
        line: lineAt(doc, match.index),
        message: `QuestionCard "${id}" não existe em questoes/`,
      });
    }
  }
  const related = Array.isArray(doc.frontmatter.relatedQuestions) ? doc.frontmatter.relatedQuestions.map(String) : [];
  for (const id of related.filter((id) => !known.has(id))) {
    findings.push({ severity: 'erro', message: `relatedQuestions cita "${id}", que não existe em questoes/` });
  }
  return findings;
}

export function checkChapterStructure(doc: StudyDocument, masked: string, subject: Subject): Finding[] {
  return [...checkSectionAnchors(doc, masked), ...checkQuestionReferences(doc, masked, subject)];
}

export function checkQuestionStructure(masked: string): Finding[] {
  const findings: Finding[] = [];
  for (const section of ['Theory', 'Resolution']) {
    if (!masked.includes(`<${section}>`)) {
      findings.push({ severity: 'erro', message: `seção <${section}> ausente` });
    } else if (!masked.includes(`</${section}>`)) {
      findings.push({ severity: 'erro', message: `<${section}> aberto sem </${section}>` });
    }
  }
  return findings;
}

/** `<Derivation>` blocks: each tag alone on its line, balanced, not nested, titled and not empty. */
export function checkDerivations(doc: StudyDocument, masked: string): Finding[] {
  const findings: Finding[] = [];
  const ownLine = new Set(
    [...masked.matchAll(DERIVATION_OPEN_LINE), ...masked.matchAll(DERIVATION_CLOSE_LINE)].map(
      (m) => m.index + m[0].indexOf('<'),
    ),
  );
  let open: { offset: number; contentStart: number } | null = null;
  for (const tag of masked.matchAll(/<(\/?)Derivation\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    const line = lineAt(doc, tag.index);
    const closing = tag[1] === '/';
    if (!ownLine.has(tag.index)) {
      findings.push({
        severity: 'erro',
        line,
        message: `${closing ? '</Derivation>' : '<Derivation>'} deve ficar sozinha na linha; senão o bloco não vira seção recolhível`,
      });
      continue;
    }
    if (!closing) {
      if (open) {
        findings.push({
          severity: 'erro',
          line,
          message: '<Derivation> dentro de outra <Derivation>: blocos não podem ser aninhados',
        });
        continue;
      }
      if (!derivationTitle(tag[2] ?? '')) {
        findings.push({
          severity: 'aviso',
          line,
          message: '<Derivation> sem title: descreva o que é deduzido (ex.: title="Dedução de H(z)")',
        });
      }
      open = { offset: tag.index, contentStart: tag.index + tag[0].length };
    } else if (!open) {
      findings.push({ severity: 'erro', line, message: '</Derivation> sem <Derivation> correspondente' });
    } else {
      if (masked.slice(open.contentStart, tag.index).trim() === '') {
        findings.push({ severity: 'aviso', line: lineAt(doc, open.offset), message: '<Derivation> vazia' });
      }
      open = null;
    }
  }
  if (open) {
    findings.push({
      severity: 'erro',
      line: lineAt(doc, open.offset),
      message: '<Derivation> aberta sem </Derivation>',
    });
  }
  return findings;
}
