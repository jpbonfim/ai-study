#!/usr/bin/env python3
"""
extract_question.py — reading, figure extraction and MDX scaffolds for exam questions (PDF).

Official tool of the explain-question skill. Commands:

  inspect           Detects the exam, the year and the questions of a PDF (--json for structured output).
  scaffold          Creates one MDX skeleton per question in archive/<materia>/questoes/; every field
                    to fill carries the TODO-SCAFFOLD marker, which `npm run validate:docs` rejects.
  text              Full text of a page range, with page markers.
  preview           Renders pages with a percentage grid into a temporary folder OUTSIDE the repository.
  crop              Crops a region of a page given in page percentages (--box L,T,R,B).
  render-page       Saves a whole page (trimmed of white margins) as a figure.
  extract-embedded  Lists the raster images embedded in a page, or saves one at native resolution.

Figures go only to archive/<materia>/questoes/ (rules in _shared/scripts/pdf_tools.py).
Question detection is a heuristic over pdftotext output: always confirm it against the PDF.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path

sys.dont_write_bytecode = True  # keep the skills folder free of __pycache__
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "_shared" / "scripts"))

from pdf_tools import (  # noqa: E402
    REPO_ROOT,
    CliError,
    FigureFolder,
    PdfDocument,
    add_figure_commands,
    add_reading_commands,
    require_subject,
    run_cli,
)

QUESTION_FIGURES = FigureFolder("questoes", "p1-2024-q3-circuito.png")
SCAFFOLD_MARKER = "TODO-SCAFFOLD"  # also defined in packages/content (document-lint), which rejects it

QUESTION_START = re.compile(
    r"^[ \t]*(?:Quest[ãa]o\s+(\d{1,2})\b|(\d{1,2})\s*(?:ª|º|°|a\.?|o\.?)?\s*Quest[ãa]o|(\d{1,2})\s*[.)][ \t]+(?=\S))",
    re.MULTILINE | re.IGNORECASE,
)
QUESTION_POINTS = re.compile(
    r"\(\s*(\d+(?:[,.]\d+)?)\s*(?:pontos|pts|pt)\s*\)|\(?Valor\s*:\s*(\d+(?:[,.]\d+)?)\)?|^\s*\((\d+[,.]\d+)\)",
    re.IGNORECASE,
)
OPTION_START = re.compile(r"^[ \t]*\(?([a-eA-E])\)[ \t]+", re.MULTILINE)
MIN_MULTIPLE_CHOICE_OPTIONS = 4
ITEM_POINTS = re.compile(r"\(\s*\d+(?:[,.]\d+)?\s*(?:pontos?|pts?)?\s*\)", re.IGNORECASE)

EXAM_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(teste|prova|lista)\s*[-_ ]?\s*(\d{1,2})\b", re.IGNORECASE), "{word} {num}"),
    (re.compile(r"\bp\s*[-_]?\s*(\d)\b", re.IGNORECASE), "P{num}"),
    (re.compile(r"\b(psub|prec|exame|rec)\b", re.IGNORECASE), "{upper}"),
]
YEAR = re.compile(r"(?<!\d)(20\d{2})(?!\d)")  # also inside names like "P1-2025gabarito"


# ─── Parsing ──────────────────────────────────────────────────────────────────


@dataclass
class ExamInfo:
    exam: str | None
    year: int | None

    def slug(self) -> str:
        if not self.exam or not self.year:
            raise CliError("avaliação ou ano não detectados: informe --exam e --year")
        return f"{re.sub(r'[^a-z0-9]+', '-', self.exam.lower()).strip('-')}-{self.year}"


@dataclass
class Question:
    number: int
    points: str | None
    type: str
    statement: str
    options: list[dict[str, str]] = field(default_factory=list)


def detect_exam(filename: str, text: str) -> ExamInfo:
    """Exam name and year from the file name first, then from the first lines of the PDF."""
    sources = [re.sub(r"[_-]+", " ", Path(filename).stem), "\n".join(text.splitlines()[:15])]
    exam = year = None
    for source in sources:
        for pattern, template in EXAM_PATTERNS:
            match = pattern.search(source) if exam is None else None
            if match:
                groups = match.groups()
                word = groups[0].capitalize() if len(groups) == 2 else ""
                exam = template.format(word=word, num=groups[-1], upper=groups[0].upper())
        if year is None and (match := YEAR.search(source)):
            year = int(match.group(1))
    return ExamInfo(exam, year)


def question_starts(text: str) -> list[tuple[int, int]]:
    """(number, offset) of question headings, keeping only the sequence 1, 2, 3... to skip numbered lists."""
    starts: list[tuple[int, int]] = []
    for match in QUESTION_START.finditer(text):
        number = int(next(group for group in match.groups() if group))
        if number == len(starts) + 1:
            starts.append((number, match.start()))
    return starts


def split_options(block: str) -> tuple[str, list[dict[str, str]]]:
    """Statement and options when the block has consecutive options (a), (b), (c)..."""
    matches = list(OPTION_START.finditer(block))
    labels = [m.group(1).lower() for m in matches]
    expected = [chr(ord("a") + i) for i in range(len(labels))]
    if len(matches) < MIN_MULTIPLE_CHOICE_OPTIONS or labels != expected:
        return block, []
    options = []
    for i, match in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(block)
        options.append({"label": match.group(1).upper(), "text": " ".join(block[match.end() : end].split())})
    # Items of an open question carry their own points ("a) (0,5 ponto) Calcule..."); alternatives never do.
    if sum(bool(ITEM_POINTS.match(option["text"])) for option in options) * 2 >= len(options):
        return block, []
    return block[: matches[0].start()], options


def parse_questions(text: str, force_type: str) -> list[Question]:
    starts = question_starts(text)
    questions = []
    for i, (number, offset) in enumerate(starts):
        end = starts[i + 1][1] if i + 1 < len(starts) else len(text)
        block = QUESTION_START.sub("", text[offset:end], count=1)
        points_match = QUESTION_POINTS.search(block.split("\n", 1)[0])
        statement, options = split_options(block)
        if force_type == "discursiva":
            statement, options = block, []
        q_type = force_type if force_type != "auto" else ("multipla_escolha" if options else "discursiva")
        points = next((group for group in points_match.groups() if group), None) if points_match else None
        statement = " ".join(QUESTION_POINTS.sub("", statement, count=1).split())
        questions.append(Question(number, points, q_type, statement, options))
    return questions


# ─── Commands ─────────────────────────────────────────────────────────────────


MIN_WORDS_PER_PAGE = 15


def read_exam(args: argparse.Namespace) -> tuple[PdfDocument, ExamInfo, list[Question]]:
    doc = PdfDocument(args.pdf)
    text = doc.full_text()
    if len(text.split()) < MIN_WORDS_PER_PAGE * doc.page_count:
        raise CliError(
            f"{doc.path.name} quase não tem camada de texto (provável digitalização). "
            + "Leia as páginas como imagem com `preview` e crie os arquivos manualmente"
        )
    detected = detect_exam(args.pdf, text)
    info = ExamInfo(getattr(args, "exam", None) or detected.exam, getattr(args, "year", None) or detected.year)
    return doc, info, parse_questions(text, args.type)


def cmd_inspect(args: argparse.Namespace) -> None:
    doc, info, questions = read_exam(args)
    if args.json:
        payload = {"exam": info.exam, "year": info.year, "questions": [asdict(q) for q in questions]}
        print(json.dumps(payload, indent=2, ensure_ascii=False))
        return
    print(f"=== {doc.path.name} ({doc.page_count} páginas) ===")
    print(f"Avaliação: {info.exam or 'NÃO DETECTADA'} | Ano: {info.year or 'NÃO DETECTADO'}")
    print(f"Questões detectadas: {len(questions)} (heurística: confirme no PDF)")
    sparse = [str(n) for n, page in enumerate(doc.pages_text(1, doc.page_count), start=1) if len(page.split()) < MIN_WORDS_PER_PAGE]
    if sparse:
        print(f"Páginas com pouco texto (figuras ou trechos digitalizados; veja com `preview`): {', '.join(sparse)}")
    for q in questions:
        kind = "Múltipla escolha" if q.type == "multipla_escolha" else "Dissertativa"
        points = f", {q.points} pts" if q.points else ""
        print(f"\nQuestão {q.number} [{kind}{points}]")
        print(f"  {q.statement[:160]}{'...' if len(q.statement) > 160 else ''}")
        for option in q.options:
            print(f"    ({option['label']}) {option['text'][:70]}")
    if not questions:
        print("\nNenhuma questão reconhecida: leia o PDF com `text`/`preview` e crie os arquivos manualmente.")


def yaml_string(value: str) -> str:
    """YAML double-quoted scalar; JSON escaping is valid YAML and keeps LaTeX backslashes intact."""
    return json.dumps(value, ensure_ascii=False)


def scaffold_content(question: Question, question_id: str, info: ExamInfo, materia: str, tag: str) -> str:
    todo = SCAFFOLD_MARKER
    lines = [
        "---",
        f"materia: {yaml_string(materia)}",
        "tags:",
        f"  - {yaml_string(tag)}",
        f"id: {yaml_string(question_id)}",
        f"title: {yaml_string(f'{todo}: título descritivo do assunto da questão')}",
        f"exam: {yaml_string(info.exam or '')}",
        f"year: {info.year}",
        f"topic: {yaml_string(todo)}",
        f"topicSlug: {yaml_string(todo)}",
        f'difficulty: "Médio"  # {todo}: Fácil | Médio | Difícil',
        f'type: "{question.type}"',
        f"# {todo}: revise o enunciado extraído (fórmulas em KaTeX, figuras em image:)",
        f"statement: {yaml_string(question.statement)}",
    ]
    if question.type == "multipla_escolha":
        lines.append("options:")
        for option in question.options:
            lines += [f"  - label: {yaml_string(option['label'])}", f"    text: {yaml_string(option['text'])}"]
        lines.append(f"correctOption: {yaml_string(todo)}")
        conclusion = f"{todo}: Portanto, a alternativa correta é a **(X)**."
    else:
        lines.append(f"expectedAnswer: {yaml_string(todo)}")
        conclusion = f"{todo}: resposta final de cada item."
    body = f"""---

<Theory>

### Fundamentação Teórica Necessária

{todo}: teoria completa necessária para resolver a questão, sem valores do enunciado.

</Theory>

<Resolution>

### Resolução Passo a Passo

#### 1. Análise dos Dados

{todo}

#### 2. Desenvolvimento

{todo}

#### 3. Conclusão

{conclusion}

</Resolution>
"""
    return "\n".join(lines) + "\n" + body


def cmd_scaffold(args: argparse.Namespace) -> None:
    subject_dir = require_subject(args.materia)
    _, info, questions = read_exam(args)
    exam_slug = info.slug()
    if not questions:
        raise CliError("nenhuma questão reconhecida; crie os arquivos manualmente a partir do PDF")
    out_dir = subject_dir / "questoes"
    out_dir.mkdir(exist_ok=True)
    for question in questions:
        question_id = f"{exam_slug}-q{question.number}"
        target = out_dir / f"{question_id}.mdx"
        if target.exists():
            print(f"[PULADO] já existe: {target.relative_to(REPO_ROOT)}")
            continue
        target.write_text(scaffold_content(question, question_id, info, args.materia, args.tag), encoding="utf-8")
        print(f"[CRIADO] {target.relative_to(REPO_ROOT)}")
    print(f"\nPreencha todo {SCAFFOLD_MARKER} e valide com: npm run validate:docs -- {out_dir.relative_to(REPO_ROOT)}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Extração de questões de provas e figuras para a skill explain-question.")
    sub = parser.add_subparsers(dest="command", required=True)
    types = ["auto", "multipla_escolha", "discursiva"]

    p = sub.add_parser("inspect", help="detecta avaliação, ano e questões do PDF")
    p.add_argument("pdf")
    p.add_argument("--type", choices=types, default="auto", help="força o tipo das questões")
    p.add_argument("--json", action="store_true", help="saída estruturada em JSON (stdout)")
    p.set_defaults(handler=cmd_inspect)

    p = sub.add_parser("scaffold", help="cria esqueletos .mdx em archive/<materia>/questoes/")
    p.add_argument("pdf")
    p.add_argument("--materia", required=True, help="slug da matéria (pasta em archive/ com materia.json)")
    p.add_argument("--tag", required=True, help="tag da avaliação, ex.: p1, teste-2")
    p.add_argument("--exam", help="nome da avaliação, ex.: P1 (padrão: detectado)")
    p.add_argument("--year", type=int, help="ano da avaliação (padrão: detectado)")
    p.add_argument("--type", choices=types, default="auto", help="força o tipo das questões")
    p.set_defaults(handler=cmd_scaffold)

    add_reading_commands(sub)
    add_figure_commands(sub, QUESTION_FIGURES)
    return parser


if __name__ == "__main__":
    sys.exit(run_cli(build_parser()))
