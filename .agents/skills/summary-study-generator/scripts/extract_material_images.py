#!/usr/bin/env python3
"""
extract_material_images.py — reading and figure extraction for course materials (PDF).

Official tool of the summary-study-generator skill. Commands:

  inspect           Page map of one or more PDFs (or folders): title, text volume, embedded images.
  text              Full text of a page range, with page markers.
  preview           Renders pages with a percentage grid into a temporary folder OUTSIDE the
                    repository, so the agent can look at them and pick crop coordinates.
  crop              Crops a region of a page given in page percentages (--box L,T,R,B).
  render-page       Saves a whole page (trimmed of white margins) as a figure.
  extract-embedded  Lists the raster images embedded in a page, or saves one at native resolution.
  notebook          Text of a Jupyter notebook (.ipynb): cells, text outputs and image markers.
  extract-notebook-image  Saves an image output of a notebook cell as a figure.

Figures go only to archive/<materia>/resumos/ (rules in _shared/scripts/pdf_tools.py).
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True  # keep the skills folder free of __pycache__
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "_shared" / "scripts"))

from pdf_tools import (  # noqa: E402
    DEFAULT_MAX_WIDTH,
    MIN_EMBEDDED_SIZE,
    CliError,
    EmbeddedImage,
    FigureFolder,
    PdfDocument,
    add_figure_commands,
    add_reading_commands,
    load_pillow,
    parse_page_range,
    resolve_figure_path,
    run_cli,
    save_figure,
)

SUMMARY_FIGURES = FigureFolder("resumos", "materia/ch03-diagrama-filtro-lms.png")
NOTEBOOK_IMAGE_TYPES = ("image/png", "image/jpeg")
MAX_OUTPUT_LINES = 40


def collect_pdfs(paths: list[str]) -> list[Path]:
    pdfs: list[Path] = []
    for raw in paths:
        path = Path(raw)
        if path.is_dir():
            pdfs.extend(sorted(p for p in path.rglob("*") if p.suffix.lower() == ".pdf"))
        elif path.is_file():
            pdfs.append(path)
        else:
            raise CliError(f"caminho não encontrado: {raw}")
    if not pdfs:
        raise CliError("nenhum PDF encontrado nos caminhos informados")
    return pdfs


def cmd_inspect(args: argparse.Namespace) -> None:
    for pdf_path in collect_pdfs(args.paths):
        doc = PdfDocument(pdf_path)
        images_by_page: dict[int, list[EmbeddedImage]] = {}
        for img in doc.embedded_images():
            images_by_page.setdefault(img.page, []).append(img)
        print("=" * 78)
        print(f"{doc.path}  ({doc.page_count} páginas)")
        print("=" * 78)
        print(" Pág | Palavras | Imagens embutidas  | Primeira linha")
        for page, text in enumerate(doc.pages_text(1, doc.page_count), start=1):
            words = len(text.split())
            lines = (re.sub(r"\s+", " ", line).strip() for line in text.splitlines())
            first_line = next((line for line in lines if line), "(sem texto: slide visual ou figura)")
            useful = [img for img in images_by_page.get(page, []) if min(img.width, img.height) >= MIN_EMBEDDED_SIZE]
            largest = max(useful, key=lambda img: img.width * img.height, default=None)
            image_info = f"{len(useful)} (maior {largest.width}x{largest.height})" if largest else "-"
            print(f" {page:3d} | {words:8d} | {image_info:<18} | {first_line[:60]}")
    print("\nPróximos passos: leia o conteúdo com `text --pages`, veja páginas com fórmulas/figuras com `preview`.")


# ─── Notebooks ────────────────────────────────────────────────────────────────


def load_notebook_cells(path: str) -> list[dict]:
    notebook_path = Path(path)
    if not notebook_path.is_file() or notebook_path.suffix != ".ipynb":
        raise CliError(f"notebook não encontrado: {path}")
    try:
        cells = json.loads(notebook_path.read_text(encoding="utf-8"))["cells"]
    except (json.JSONDecodeError, KeyError) as err:
        raise CliError(f"{path} não é um notebook Jupyter válido: {err}") from None
    return cells


def joined(value) -> str:
    return "".join(value) if isinstance(value, list) else str(value or "")


def output_images(cell: dict) -> list[bytes]:
    """Images of a cell's outputs, in display order (base64 PNG/JPEG)."""
    images = []
    for output in cell.get("outputs", []):
        data = output.get("data", {})
        mime = next((m for m in NOTEBOOK_IMAGE_TYPES if m in data), None)
        if mime:
            images.append(base64.b64decode(joined(data[mime])))
    return images


def output_text(output: dict) -> str:
    if output.get("output_type") == "stream":
        return joined(output.get("text"))
    if output.get("output_type") == "error":
        return f"{output.get('ename')}: {output.get('evalue')}"
    data = output.get("data", {})
    if any(mime in data for mime in NOTEBOOK_IMAGE_TYPES):
        return ""
    return joined(data.get("text/plain"))


def cmd_notebook(args: argparse.Namespace) -> None:
    cells = load_notebook_cells(args.notebook)
    selected = parse_page_range(args.cells, len(cells), unit="células") if args.cells else range(1, len(cells) + 1)
    for number in selected:
        cell = cells[number - 1]
        print(f"\n===== célula {number}/{len(cells)} [{cell.get('cell_type')}] =====")
        print(joined(cell.get("source")).rstrip())
        for output in cell.get("outputs", []):
            lines = output_text(output).rstrip().splitlines()
            if lines:
                print("----- saída -----")
                print("\n".join(lines[:MAX_OUTPUT_LINES]))
                if len(lines) > MAX_OUTPUT_LINES:
                    print(f"[... mais {len(lines) - MAX_OUTPUT_LINES} linhas]")
        for index, _ in enumerate(output_images(cell)):
            print(f"[imagem de saída --index {index}: salve com extract-notebook-image --cell {number} --index {index}]")


def cmd_extract_notebook_image(args: argparse.Namespace) -> None:
    Image, _, _ = load_pillow()
    cells = load_notebook_cells(args.notebook)
    cell_number = parse_page_range(str(args.cell), len(cells), unit="células")[0]
    images = output_images(cells[cell_number - 1])
    if not images:
        raise CliError(f"a célula {cell_number} não tem imagens de saída (veja os marcadores do comando notebook)")
    if not 0 <= args.index < len(images):
        raise CliError(f"a célula {cell_number} tem {len(images)} imagem(ns) de saída; --index deve ir de 0 a {len(images) - 1}")
    output = resolve_figure_path(args.output, SUMMARY_FIGURES, args.force)
    with Image.open(io.BytesIO(images[args.index])) as raw:
        picture = raw.convert("RGBA")
    background = Image.new("RGB", picture.size, "white")
    background.paste(picture, mask=picture.getchannel("A"))
    save_figure(background, output, args.max_width)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Leitura de materiais em PDF e extração de figuras para resumos.")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("inspect", help="mapa de páginas de PDFs ou pastas de PDFs")
    p.add_argument("paths", nargs="+", help="PDF(s) ou pasta(s) com PDFs")
    p.set_defaults(handler=cmd_inspect)

    p = sub.add_parser("notebook", help="texto de um notebook .ipynb: células, saídas e marcadores de imagem")
    p.add_argument("notebook")
    p.add_argument("--cells", help="ex.: 3, 3-7 ou 1,4-6 (padrão: todas)")
    p.set_defaults(handler=cmd_notebook)

    p = sub.add_parser("extract-notebook-image", help="salva uma imagem de saída de uma célula do notebook")
    p.add_argument("notebook")
    p.add_argument("--cell", type=int, required=True, help="número da célula (veja o comando notebook)")
    p.add_argument("--index", type=int, default=0, help="índice da imagem na saída da célula")
    p.add_argument("--output", required=True, help=f"archive/<materia>/resumos/{SUMMARY_FIGURES.example}")
    p.add_argument("--force", action="store_true", help="substitui um arquivo existente")
    p.add_argument("--max-width", type=int, default=DEFAULT_MAX_WIDTH, help="largura máxima em px")
    p.set_defaults(handler=cmd_extract_notebook_image)

    add_reading_commands(sub)
    add_figure_commands(sub, SUMMARY_FIGURES)
    return parser


if __name__ == "__main__":
    sys.exit(run_cli(build_parser()))
