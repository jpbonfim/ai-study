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

Figures go only to archive/<materia>/resumos/ (rules in _shared/scripts/pdf_tools.py).
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True  # keep the skills folder free of __pycache__
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "_shared" / "scripts"))

from pdf_tools import (  # noqa: E402
    MIN_EMBEDDED_SIZE,
    CliError,
    EmbeddedImage,
    FigureFolder,
    PdfDocument,
    add_figure_commands,
    add_reading_commands,
    run_cli,
)

SUMMARY_FIGURES = FigureFolder("resumos", "materia/ch03-diagrama-filtro-lms.png")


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


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Leitura de materiais em PDF e extração de figuras para resumos.")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("inspect", help="mapa de páginas de PDFs ou pastas de PDFs")
    p.add_argument("paths", nargs="+", help="PDF(s) ou pasta(s) com PDFs")
    p.set_defaults(handler=cmd_inspect)

    add_reading_commands(sub)
    add_figure_commands(sub, SUMMARY_FIGURES)
    return parser


if __name__ == "__main__":
    sys.exit(run_cli(build_parser()))
