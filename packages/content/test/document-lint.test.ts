import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectDocuments, type Finding, lintStudyDocuments, SCAFFOLD_MARKER } from '../src/node';

let archive: string;

function write(relPath: string, content: string | Buffer): string {
  const file = path.join(archive, relPath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

/** Minimal PNG: signature + IHDR header, enough for the width check. */
function png(width: number): Buffer {
  const header = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
  header.writeUInt32BE(13, 8);
  header.write('IHDR', 12, 'ascii');
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(10, 20);
  return header;
}

const SUBJECT = { slug: 'pds', name: 'PDS', description: 'Processamento digital de sinais' };

function chapter(body: string, extraFrontmatter = ''): string {
  return [
    '---',
    'materia: "pds"',
    'type: "materia"',
    'tags: ["p1"]',
    'title: "Cap"',
    'topic: "T"',
    'chapter: 1',
    'order: 1',
    'description: "D"',
    'sections:',
    '  - id: "sec-1-1-a"',
    '    title: "1.1 A"',
    ...(extraFrontmatter ? [extraFrontmatter] : []),
    '---',
    '',
    '<div id="sec-1-1-a"></div>',
    '',
    '## 1.1 A',
    '',
    body,
    '',
  ].join('\n');
}

function question(id: string, body = '<Theory>\nT\n</Theory>\n\n<Resolution>\nR\n</Resolution>', extra = ''): string {
  return [
    '---',
    'materia: "pds"',
    'tags: ["p1"]',
    `id: "${id}"`,
    'title: "Q"',
    'exam: "P1"',
    'year: 2024',
    'topic: "T"',
    'topicSlug: "t"',
    'difficulty: "Médio"',
    'type: "discursiva"',
    ...(extra ? [extra] : []),
    '---',
    '',
    body,
    '',
  ].join('\n');
}

/** Findings of the report for `file` (document, subject folder or image folder). */
function findingsFor(file: string, files = [file]): Finding[] {
  return lintStudyDocuments(files).find((report) => report.path === file)?.findings ?? [];
}

function messages(findings: Finding[]): string[] {
  return findings.map((f) => `${f.severity}${f.line ? `@${f.line}` : ''}: ${f.message}`);
}

/** 1-based line of the first line of `file` that contains `needle`. */
function lineOf(file: string, needle: string): number {
  const index = fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .findIndex((line) => line.includes(needle));
  if (index < 0) throw new Error(`"${needle}" not found in ${file}`);
  return index + 1;
}

beforeEach(() => {
  archive = fs.mkdtempSync(path.join(os.tmpdir(), 'document-lint-'));
  write('pds/materia.json', JSON.stringify(SUBJECT));
});
afterEach(() => fs.rmSync(archive, { recursive: true, force: true }));

describe('lintStudyDocuments: clean documents', () => {
  it('accepts a well-formed chapter and question without findings', () => {
    write('pds/questoes/p1-2024-q1.mdx', question('p1-2024-q1'));
    write('pds/resumos/materia/ch01-filtro.png', png(800));
    const file = write(
      'pds/resumos/materia/01-cap.mdx',
      chapter(
        [
          'Inline $x_{\\text{saída}}$, um preço de \\$5 e código `$x$`.',
          '',
          '```python',
          'preco = "$5"',
          '```',
          '',
          '$$',
          'y[n] = \\sum_{k=0}^{M} b_k x[n-k]',
          '$$',
          '',
          '![Diagrama do filtro](./ch01-filtro.png)',
          '',
          '<QuestionCard id="p1-2024-q1" />',
        ].join('\n'),
        'relatedQuestions: ["p1-2024-q1"]',
      ),
    );
    const reports = lintStudyDocuments([file]);
    expect(reports.flatMap((r) => r.findings)).toEqual([]);
    expect(reports.map((r) => r.scope).sort()).toEqual(['document', 'subject']);
  });
});

describe('lintStudyDocuments: math', () => {
  it('reports an unpaired $ with its file line', () => {
    const file = write('pds/resumos/materia/01-cap.mdx', chapter('Linha 1.\n\nCusto de $ 3 sem fechar.'));
    expect(messages(findingsFor(file))).toEqual([
      `erro@${lineOf(file, 'Custo de')}: cifrão sem par: a fórmula aparecerá como texto cru (feche o $ ou escape um cifrão literal com \\$)`,
    ]);
  });

  it('reports formulas KaTeX cannot render, located on the right line', () => {
    const file = write('pds/resumos/materia/01-cap.mdx', chapter('Texto.\n\n$$\n\\frac{1}{\n$$'));
    const [finding] = findingsFor(file);
    expect(finding?.severity).toBe('erro');
    expect(finding?.line).toBe(lineOf(file, '\\frac{1}{'));
    expect(finding?.message).toMatch(/^KaTeX não renderiza "\\\\frac\{1\}\{"/);
  });

  it('warns about accented letters outside \\text{}', () => {
    const file = write('pds/resumos/materia/01-cap.mdx', chapter('$V_{saída}$ e $V_{\\text{entrada}}$'));
    expect(messages(findingsFor(file))).toEqual([
      `aviso@${lineOf(file, 'V_{saída}')}: letra acentuada "í" fora de \\text{} na fórmula "V_{saída}": use \\text{...}`,
    ]);
  });
});

describe('lintStudyDocuments: chapter structure', () => {
  it('reports sections without anchors and anchors without sections', () => {
    const file = write(
      'pds/resumos/materia/01-cap.mdx',
      chapter('<div id="sec-extra"></div>\n\n## 1.2 B', '  - id: "sec-1-2-b"\n    title: "1.2 B"'),
    );
    expect(messages(findingsFor(file))).toEqual([
      'erro: seção "sec-1-2-b" não tem âncora no texto: o sumário apontaria para nada (falta <div id="sec-1-2-b"></div>)',
      `aviso@${lineOf(file, 'sec-extra')}: âncora "sec-extra" não está em sections`,
    ]);
  });

  it('reports duplicated section ids, order mismatches and missing ## headings', () => {
    const extra = [
      '  - id: "sec-1-1-a"',
      '    title: "1.1 A de novo"',
      '  - id: "sec-1-3-c"',
      '    title: "1.3 C"',
      '  - id: "sec-1-2-b"',
      '    title: "1.2 B"',
    ].join('\n');
    const file = write(
      'pds/resumos/materia/01-cap.mdx',
      chapter('<div id="sec-1-2-b"></div>\n\n## 1.2 B\n\n<div id="sec-1-3-c"></div>', extra),
    );
    expect(messages(findingsFor(file))).toEqual([
      'erro: id de seção duplicado: "sec-1-1-a"',
      'aviso: a ordem de sections difere da ordem das âncoras no texto',
      'aviso: 2 títulos "## " para 4 entradas em sections: cada seção deve ter um "##"',
    ]);
  });

  it('warns about section ids that are not ASCII kebab-case', () => {
    const file = write(
      'pds/resumos/materia/01-cap.mdx',
      chapter('<div id="redução-de-malhas"></div>\n\n## 1.2 B', '  - id: "redução-de-malhas"\n    title: "1.2 B"'),
    );
    expect(messages(findingsFor(file))).toEqual([
      'aviso: id de seção "redução-de-malhas" fora do padrão: use letras minúsculas sem acento, números e hífens (ex.: sec-1-2-routh)',
    ]);
  });

  it('reports QuestionCard and relatedQuestions ids that do not exist', () => {
    write('pds/questoes/q1.mdx', question('q1'));
    const file = write(
      'pds/resumos/materia/01-cap.mdx',
      chapter('<QuestionCard id="q1" />\n<QuestionCard id="q9" />', 'relatedQuestions: ["q1", "q8"]'),
    );
    expect(messages(findingsFor(file))).toEqual([
      `erro@${lineOf(file, '"q9"')}: QuestionCard "q9" não existe em questoes/`,
      'erro: relatedQuestions cita "q8", que não existe em questoes/',
    ]);
  });

  it('reports MDX import/export statements outside code', () => {
    const file = write(
      'pds/resumos/materia/01-cap.mdx',
      chapter("import X from './x'\n\n```js\nexport const a = 1;\n```"),
    );
    expect(messages(findingsFor(file))).toEqual([
      `erro@${lineOf(file, 'import X')}: import/export de MDX não é suportado pelo renderizador e aparecerá como texto`,
    ]);
  });
});

describe('lintStudyDocuments: frontmatter', () => {
  it('reports missing tags, a materia that differs from the folder and schema errors', () => {
    const file = write(
      'pds/resumos/materia/01-cap.mdx',
      chapter('Texto.')
        .replace('materia: "pds"', 'materia: "outra"')
        .replace('tags: ["p1"]\n', '')
        .replace('chapter: 1\n', ''),
    );
    expect(messages(findingsFor(file)).sort()).toEqual([
      'erro: campo tags ausente: o app assumiria a tag "teste-1"',
      'erro: frontmatter: chapter: Invalid input: expected number, received undefined',
      'erro: materia: "outra" difere da pasta "pds"',
    ]);
  });

  it(`reports ${SCAFFOLD_MARKER} placeholders left by the question scaffold`, () => {
    const file = write(
      'pds/questoes/q1.mdx',
      question(
        'q1',
        `<Theory>\n${SCAFFOLD_MARKER}\n</Theory>\n<Resolution>\nR\n</Resolution>`,
        `expectedAnswer: "${SCAFFOLD_MARKER}"`,
      ),
    );
    const bodyMarkerLine = lineOf(file, '<Theory>') + 1;
    expect(findingsFor(file).map((f) => f.line)).toEqual([lineOf(file, 'expectedAnswer'), bodyMarkerLine]);
  });
});

describe('lintStudyDocuments: questions', () => {
  it('reports missing or unclosed <Theory> and <Resolution>', () => {
    const file = write('pds/questoes/q1.mdx', question('q1', '<Theory>\nT\n\n`<Resolution>` só em código'));
    expect(messages(findingsFor(file))).toEqual([
      'erro: <Theory> aberto sem </Theory>',
      'erro: seção <Resolution> ausente',
    ]);
  });

  it('reports a missing frontmatter image once, through the schema', () => {
    const file = write('pds/questoes/q1.mdx', question('q1', undefined, 'image: "./figura.png"'));
    expect(messages(findingsFor(file))).toEqual(['erro: frontmatter: imagem não encontrada: ./figura.png']);
  });
});

describe('lintStudyDocuments: images', () => {
  it('reports missing, non-relative, undescribed, badly named and heavy images', () => {
    write('pds/resumos/materia/Figura_Ruim.png', png(100));
    write('pds/resumos/materia/ch01-grande.png', png(3000));
    const file = write(
      'pds/resumos/materia/01-cap.mdx',
      chapter(
        [
          '![](./Figura_Ruim.png)',
          '![Ausente](./ausente.png)',
          '![Absoluta](/img/x.png)',
          '![Grande](./ch01-grande.png)',
        ].join('\n'),
      ),
    );
    expect(messages(findingsFor(file))).toEqual([
      `aviso@${lineOf(file, 'Figura_Ruim')}: imagem ./Figura_Ruim.png sem texto alternativo (descreva a figura)`,
      `aviso@${lineOf(file, 'Figura_Ruim')}: nome de imagem fora do padrão kebab-case: Figura_Ruim.png`,
      `erro@${lineOf(file, 'ausente.png')}: imagem não encontrada: ./ausente.png`,
      `erro@${lineOf(file, '/img/x.png')}: imagem "/img/x.png" deve usar caminho relativo "./<nome>" na mesma pasta do documento`,
      `aviso@${lineOf(file, 'ch01-grande')}: imagem pesada: ./ch01-grande.png (0 KB, 3000px de largura)`,
    ]);
  });

  it('reads alt texts with brackets, so their images are checked and counted as referenced', () => {
    write('pds/resumos/materia/ch01-curva.png', png(10));
    const file = write(
      'pds/resumos/materia/01-cap.mdx',
      chapter('![Curva para [a] e b](./ch01-curva.png)\n\n![Falta [z]](./ausente.png)'),
    );
    expect(messages(findingsFor(file))).toEqual([
      `erro@${lineOf(file, 'ausente.png')}: imagem não encontrada: ./ausente.png`,
    ]);
    expect(findingsFor(path.dirname(file), [file])).toEqual([]);
  });

  it('reports images that no document of the folder references', () => {
    write('pds/resumos/materia/ch01-usada.png', png(10));
    write('pds/resumos/materia/sobra.png', png(10));
    const file = write('pds/resumos/materia/01-cap.mdx', chapter('![Usada](./ch01-usada.png)'));
    const folder = path.dirname(file);
    expect(messages(findingsFor(folder, [file]))).toEqual([
      'aviso: imagem não referenciada por nenhum documento da pasta: sobra.png (sobra de extração? apague-a)',
    ]);
  });
});

describe('lintStudyDocuments: subject', () => {
  const subjectDir = () => path.join(archive, 'pds');

  it('reports a missing or invalid materia.json', () => {
    const file = write('pds/resumos/materia/01-cap.mdx', chapter('Texto.'));
    fs.rmSync(path.join(archive, 'pds/materia.json'));
    expect(messages(findingsFor(subjectDir(), [file]))).toEqual([
      'erro: materia.json ausente: a matéria não aparece no app',
    ]);
    write('pds/materia.json', '{ invalido');
    expect(findingsFor(subjectDir(), [file])[0]?.message).toMatch(/^materia.json não é JSON válido/);
  });

  it('reports a slug mismatch, duplicated chapter order and duplicated question ids', () => {
    write('pds/materia.json', JSON.stringify({ ...SUBJECT, slug: 'outra' }));
    const file = write('pds/resumos/materia/01-cap.mdx', chapter('Texto.'));
    write('pds/resumos/materia/02-cap.mdx', chapter('Texto.'));
    write('pds/questoes/a.mdx', question('q1'));
    write('pds/questoes/b.mdx', question('q1'));
    expect(messages(findingsFor(subjectDir(), [file]))).toEqual([
      'erro: materia.json: slug "outra" difere da pasta "pds"',
      'aviso: order 1 repetido em 01-cap.mdx, 02-cap.mdx (ordem ambígua no sumário)',
      'erro: id de questão "q1" repetido em a.mdx, b.mdx',
    ]);
  });
});

describe('collectDocuments', () => {
  it('expands folders into markdown files and reports files outside resumos/ and questoes/', () => {
    const chapterFile = write('pds/resumos/materia/01-cap.mdx', chapter('Texto.'));
    const loose = write('pds/notas.md', '# nota');
    write('pds/resumos/materia/ch01.png', png(10));
    expect(collectDocuments([path.join(archive, 'pds')])).toEqual([loose, chapterFile].sort());
    expect(messages(findingsFor(loose))).toEqual([
      'erro: fora de <materia>/resumos/ ou <materia>/questoes/: o app não lê este arquivo',
    ]);
  });

  it('throws on paths that do not exist', () => {
    expect(() => collectDocuments([path.join(archive, 'nada')])).toThrow(/caminho não encontrado/);
  });
});

describe('lintStudyDocuments: <Derivation>', () => {
  it('accepts well-formed, titled blocks', () => {
    const file = write(
      'pds/resumos/materia/01-cap.mdx',
      chapter('Resultado.\n<Derivation title="Dedução de $y$ para $x > 0$">\nPasso.\n</Derivation>\nTexto.'),
    );
    expect(findingsFor(file)).toEqual([]);
  });

  it('reports tags off their own line, nesting, unmatched tags, missing titles and empty blocks', () => {
    const file = write(
      'pds/resumos/materia/01-cap.mdx',
      chapter(
        [
          'Texto <Derivation title="inline"> aqui.',
          '<Derivation>',
          '<Derivation title="aninhada">',
          '</Derivation>',
          '</Derivation>',
          '<Derivation title="vazia">',
          '</Derivation>',
          '<Derivation title="aberta">',
        ].join('\n'),
      ),
    );
    expect(messages(findingsFor(file))).toEqual([
      `erro@${lineOf(file, 'inline')}: <Derivation> deve ficar sozinha na linha; senão o bloco não vira seção recolhível`,
      `aviso@${lineOf(file, '<Derivation>')}: <Derivation> sem title: descreva o que é deduzido (ex.: title="Dedução de H(z)")`,
      `erro@${lineOf(file, 'aninhada')}: <Derivation> dentro de outra <Derivation>: blocos não podem ser aninhados`,
      `erro@${lineOf(file, 'aninhada') + 2}: </Derivation> sem <Derivation> correspondente`,
      `aviso@${lineOf(file, 'vazia')}: <Derivation> vazia`,
      `erro@${lineOf(file, 'aberta')}: <Derivation> aberta sem </Derivation>`,
    ]);
  });
});
