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

Every figure is written only inside archive/<materia>/resumos/, with a kebab-case .png name, never
overwriting an existing file unless --force is given, and downscaled to --max-width.
Requirements: poppler-utils (pdfinfo, pdftotext, pdftoppm, pdfimages) and Pillow.
"""

from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[4]
ARCHIVE_DIR = REPO_ROOT / "archive"
PREVIEW_DIR = Path(tempfile.gettempdir()) / "ai-study-previews"

FIGURE_NAME = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*\.png$")
WHITE_THRESHOLD = 245
DEFAULT_DPI = 200
PREVIEW_DPI = 100
DEFAULT_MAX_WIDTH = 1600
DEFAULT_PADDING = 12
MIN_EMBEDDED_SIZE = 150


class CliError(Exception):
    """Expected failure: reported to the agent as a clear message, without a traceback."""


# ─── External tools ───────────────────────────────────────────────────────────


def require_tools(*names: str) -> None:
    missing = [name for name in names if shutil.which(name) is None]
    if missing:
        raise CliError(
            f"ferramenta(s) ausente(s): {', '.join(missing)}. "
            "Instale o poppler (Debian/Ubuntu: sudo apt install poppler-utils; macOS: brew install poppler)."
        )


def load_pillow():
    try:
        from PIL import Image, ImageDraw, ImageOps
    except ImportError as err:
        raise CliError("Pillow não está instalado. Instale com: python3 -m pip install --user Pillow") from err
    return Image, ImageDraw, ImageOps


def run(cmd: list[str]) -> str:
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise CliError(f"falha ao executar {cmd[0]}: {result.stderr.strip() or 'erro desconhecido'}")
    return result.stdout


# ─── PDF access ───────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class EmbeddedImage:
    page: int
    index_in_page: int
    width: int
    height: int
    encoding: str


class PdfDocument:
    """Read-only view of a PDF through poppler, with page numbers checked against the document."""

    def __init__(self, path: str | Path):
        self.path = Path(path)
        if not self.path.is_file():
            raise CliError(f"arquivo não encontrado: {self.path}")
        if self.path.suffix.lower() != ".pdf":
            raise CliError(f"não é um PDF: {self.path}")
        require_tools("pdfinfo", "pdftotext", "pdftoppm", "pdfimages")
        self.page_count = self._read_page_count()

    def _read_page_count(self) -> int:
        match = re.search(r"^Pages:\s+(\d+)", run(["pdfinfo", str(self.path)]), re.MULTILINE)
        if not match:
            raise CliError(f"não foi possível ler o número de páginas de {self.path}")
        return int(match.group(1))

    def check_page(self, page: int) -> int:
        if not 1 <= page <= self.page_count:
            raise CliError(f"página {page} fora do intervalo de {self.path.name} (1 a {self.page_count})")
        return page

    def pages_text(self, first: int, last: int) -> list[str]:
        """Text of pages first..last (inclusive), one entry per page."""
        self.check_page(first)
        self.check_page(last)
        raw = run(["pdftotext", "-f", str(first), "-l", str(last), "-layout", str(self.path), "-"])
        pages = normalize_text(raw).split("\f")  # pdftotext ends every page with a form feed
        expected = last - first + 1
        return (pages + [""] * expected)[:expected]

    def page_text(self, page: int) -> str:
        return self.pages_text(page, page)[0]

    def embedded_images(self) -> list[EmbeddedImage]:
        """Raster images drawn on each page; soft masks (alpha channels) are not separate figures."""
        images: list[EmbeddedImage] = []
        per_page: dict[int, int] = {}
        for line in run(["pdfimages", "-list", str(self.path)]).splitlines()[2:]:
            cols = line.split()
            if len(cols) < 9 or cols[2] != "image":
                continue
            page = int(cols[0])
            index = per_page.get(page, 0)
            per_page[page] = index + 1
            images.append(EmbeddedImage(page, index, int(cols[3]), int(cols[4]), cols[8]))
        return images

    def render(self, page: int, dpi: int, workdir: Path):
        """Renders one page to a Pillow image (RGB)."""
        Image, _, _ = load_pillow()
        self.check_page(page)
        prefix = workdir / "page"
        run(["pdftoppm", "-png", "-r", str(dpi), "-f", str(page), "-l", str(page), str(self.path), str(prefix)])
        generated = sorted(workdir.glob("page*.png"))
        if not generated:
            raise CliError(f"pdftoppm não gerou a página {page} de {self.path.name}")
        with Image.open(generated[0]) as rendered:
            return rendered.convert("RGB")

    def extract_embedded(self, page: int, index_in_page: int, workdir: Path):
        """Extracts one embedded image of a page at native resolution (alpha flattened on white)."""
        Image, _, _ = load_pillow()
        self.check_page(page)
        on_page = [img for img in self.embedded_images() if img.page == page]
        if not on_page:
            raise CliError(f"a página {page} não tem imagens embutidas; use crop ou render-page")
        if not 0 <= index_in_page < len(on_page):
            raise CliError(f"índice {index_in_page} inválido: a página {page} tem {len(on_page)} imagem(ns) (0 a {len(on_page) - 1})")
        page_args = ["-f", str(page), "-l", str(page)]
        run(["pdfimages", "-png", *page_args, str(self.path), str(workdir / "img")])
        # Files come out in drawing order, the same order as `-list`; a soft mask follows its image.
        kinds = [line.split()[2] for line in run(["pdfimages", "-list", *page_args, str(self.path)]).splitlines()[2:]]
        files = sorted(workdir.glob("img-*.png"))
        if len(files) != len(kinds):
            raise CliError(f"pdfimages gerou {len(files)} arquivos para {len(kinds)} entradas na página {page}")
        images: list[tuple[Path, Path | None]] = []
        for pos, (file, kind) in enumerate(zip(files, kinds)):
            if kind == "image":
                has_mask = pos + 1 < len(kinds) and kinds[pos + 1] == "smask"
                images.append((file, files[pos + 1] if has_mask else None))
        image_file, mask_file = images[index_in_page]
        with Image.open(image_file) as raw:
            picture = raw.convert("RGB")
        if mask_file is not None:
            with Image.open(mask_file) as mask:
                background = Image.new("RGB", picture.size, "white")
                background.paste(picture, mask=mask.convert("L").resize(picture.size))
                picture = background
        return picture


def normalize_text(text: str) -> str:
    """Fixes accents that pdftotext emits as base letter + combining mark (e.g. 'ı́' instead of 'í')."""
    text = text.replace("ı́", "í").replace("ı̀", "ì").replace("ı̂", "î")
    return unicodedata.normalize("NFC", text)


def parse_page_range(spec: str, page_count: int) -> list[int]:
    """'3', '3-7' or '1,4-6' → sorted page list, validated against the document."""
    pages: set[int] = set()
    for part in spec.split(","):
        part = part.strip()
        match = re.fullmatch(r"(\d+)(?:-(\d+))?", part)
        if not match:
            raise CliError(f"intervalo de páginas inválido: '{part}' (use 3, 3-7 ou 1,4-6)")
        start = int(match.group(1))
        end = int(match.group(2) or start)
        if start > end:
            raise CliError(f"intervalo de páginas invertido: '{part}'")
        if start < 1 or end > page_count:
            raise CliError(f"páginas {part} fora do intervalo do documento (1 a {page_count})")
        pages.update(range(start, end + 1))
    return sorted(pages)


# ─── Figure output ────────────────────────────────────────────────────────────


def resolve_figure_path(output: str, force: bool) -> Path:
    """Accepts only kebab-case .png files inside archive/<materia>/resumos/ that do not exist yet."""
    path = Path(output).expanduser()
    path = (path if path.is_absolute() else Path.cwd() / path).resolve()
    try:
        parts = path.relative_to(ARCHIVE_DIR.resolve()).parts
    except ValueError:
        raise CliError(f"destino fora de archive/: {path}. Figuras de resumo ficam em archive/<materia>/resumos/") from None
    if len(parts) < 3 or parts[1] != "resumos":
        raise CliError(f"destino inválido: {path}. Use archive/<materia>/resumos/materia/<nome>.png (ou archive/<materia>/resumos/<nome>.png)")
    if not (ARCHIVE_DIR / parts[0]).is_dir():
        raise CliError(f"matéria '{parts[0]}' não existe em archive/. Crie archive/{parts[0]}/materia.json antes de extrair figuras")
    if not FIGURE_NAME.match(path.name):
        raise CliError(f"nome inválido: '{path.name}'. Use kebab-case .png com prefixo do capítulo, ex.: ch03-diagrama-filtro-lms.png")
    if path.exists() and not force:
        raise CliError(f"{path.name} já existe (pode estar em uso por outro capítulo). Escolha outro nome ou use --force para substituir")
    return path


def trim_white_margins(picture, padding: int):
    """Crops the picture to its non-white content plus padding; unchanged when the picture is blank."""
    _, _, ImageOps = load_pillow()
    ink = ImageOps.invert(picture.convert("L")).point(lambda v: 255 if v > 255 - WHITE_THRESHOLD else 0)
    bbox = ink.getbbox()
    if bbox is None:
        return picture
    left, top, right, bottom = bbox
    return picture.crop(
        (max(0, left - padding), max(0, top - padding), min(picture.width, right + padding), min(picture.height, bottom + padding))
    )


def save_figure(picture, path: Path, max_width: int) -> None:
    Image, _, _ = load_pillow()
    if picture.width > max_width:
        height = round(picture.height * max_width / picture.width)
        picture = picture.resize((max_width, height), Image.LANCZOS)
    path.parent.mkdir(parents=True, exist_ok=True)
    picture.save(path, optimize=True)
    size_kb = path.stat().st_size / 1024
    print(f"[OK] {path.relative_to(REPO_ROOT)} ({picture.width}x{picture.height}px, {size_kb:.0f} KB)")
    print(f"     Confira o resultado abrindo a imagem antes de referenciá-la: ![Descrição](./{path.name})")


def parse_box(spec: str) -> tuple[float, float, float, float]:
    try:
        left, top, right, bottom = (float(value) for value in spec.split(","))
    except ValueError:
        raise CliError(f"--box inválido: '{spec}'. Use L,T,R,B em porcentagem da página, ex.: 10,25,90,70") from None
    if not (0 <= left < right <= 100 and 0 <= top < bottom <= 100):
        raise CliError(f"--box inválido: '{spec}'. Exige 0 <= L < R <= 100 e 0 <= T < B <= 100")
    return left, top, right, bottom


# ─── Commands ─────────────────────────────────────────────────────────────────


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


def cmd_inspect(args) -> None:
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


def cmd_text(args) -> None:
    doc = PdfDocument(args.pdf)
    pages = parse_page_range(args.pages, doc.page_count) if args.pages else list(range(1, doc.page_count + 1))
    texts = doc.pages_text(pages[0], pages[-1])
    for page in pages:
        print(f"\n===== {doc.path.name} — página {page}/{doc.page_count} =====")
        print(texts[page - pages[0]].rstrip())


def draw_percentage_grid(picture):
    """Overlays lines every 10% (labelled) and 5% (light) so coordinates can be read off the image."""
    _, ImageDraw, _ = load_pillow()
    canvas = picture.copy()
    draw = ImageDraw.Draw(canvas)
    width, height = canvas.size
    for pct in range(5, 100, 5):
        major = pct % 10 == 0
        color = (220, 0, 0) if major else (255, 170, 170)
        x, y = round(width * pct / 100), round(height * pct / 100)
        draw.line([(x, 0), (x, height)], fill=color, width=1)
        draw.line([(0, y), (width, y)], fill=color, width=1)
        if major:
            draw.text((x + 2, 2), str(pct), fill=color)
            draw.text((2, y + 2), str(pct), fill=color)
    return canvas


def cmd_preview(args) -> None:
    doc = PdfDocument(args.pdf)
    outdir = Path(args.outdir).resolve() if args.outdir else PREVIEW_DIR
    if outdir.is_relative_to(REPO_ROOT.resolve()):
        raise CliError("prévias são descartáveis e não podem ser salvas dentro do repositório; omita --outdir")
    outdir.mkdir(parents=True, exist_ok=True)
    for page in parse_page_range(args.pages, doc.page_count):
        with tempfile.TemporaryDirectory() as workdir:
            picture = doc.render(page, args.dpi, Path(workdir))
        target = outdir / f"{re.sub(r'[^a-zA-Z0-9]+', '-', doc.path.stem).strip('-').lower()}-p{page:03d}.png"
        draw_percentage_grid(picture).save(target)
        print(f"[PRÉVIA] página {page}: {target}")
    print("A grade marca porcentagens da página (vermelho forte a cada 10%, claro a cada 5%).")
    print("Use as coordenadas lidas em: crop --box ESQUERDA,TOPO,DIREITA,BASE")


def cmd_crop(args) -> None:
    doc = PdfDocument(args.pdf)
    doc.check_page(args.page)
    left, top, right, bottom = parse_box(args.box)
    output = resolve_figure_path(args.output, args.force)
    with tempfile.TemporaryDirectory() as workdir:
        page_image = doc.render(args.page, args.dpi, Path(workdir))
    width, height = page_image.size
    region = page_image.crop((round(width * left / 100), round(height * top / 100), round(width * right / 100), round(height * bottom / 100)))
    if not args.no_trim:
        region = trim_white_margins(region, args.padding)
    save_figure(region, output, args.max_width)


def cmd_render_page(args) -> None:
    doc = PdfDocument(args.pdf)
    doc.check_page(args.page)
    output = resolve_figure_path(args.output, args.force)
    with tempfile.TemporaryDirectory() as workdir:
        page_image = doc.render(args.page, args.dpi, Path(workdir))
    save_figure(trim_white_margins(page_image, args.padding), output, args.max_width)


def cmd_extract_embedded(args) -> None:
    doc = PdfDocument(args.pdf)
    doc.check_page(args.page)
    on_page = [img for img in doc.embedded_images() if img.page == args.page]
    if args.index is None:
        if not on_page:
            print(f"A página {args.page} não tem imagens embutidas (figura vetorial ou texto): use crop ou render-page.")
            return
        print(f"Imagens embutidas na página {args.page}:")
        for img in on_page:
            hint = "" if min(img.width, img.height) >= MIN_EMBEDDED_SIZE else "  (pequena: provável ícone/logo)"
            print(f"  --index {img.index_in_page}: {img.width}x{img.height}px ({img.encoding}){hint}")
        print("Salve uma com: extract-embedded <pdf> --page N --index K --output archive/<materia>/resumos/materia/<nome>.png")
        return
    if args.output is None:
        raise CliError("--output é obrigatório junto com --index")
    output = resolve_figure_path(args.output, args.force)
    with tempfile.TemporaryDirectory() as workdir:
        picture = doc.extract_embedded(args.page, args.index, Path(workdir))
    if min(picture.size) < MIN_EMBEDDED_SIZE:
        print(f"[AVISO] imagem pequena ({picture.width}x{picture.height}px): confirme que não é ícone ou logotipo.")
    save_figure(picture, output, args.max_width)


# ─── CLI ──────────────────────────────────────────────────────────────────────


def add_output_options(parser: argparse.ArgumentParser, required: bool = True) -> None:
    parser.add_argument("--output", required=required, help="archive/<materia>/resumos/materia/<chNN-nome>.png")
    parser.add_argument("--force", action="store_true", help="substitui um arquivo existente")
    parser.add_argument("--max-width", type=int, default=DEFAULT_MAX_WIDTH, help=f"largura máxima em px (padrão {DEFAULT_MAX_WIDTH})")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Leitura de materiais em PDF e extração de figuras para resumos.")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("inspect", help="mapa de páginas de PDFs ou pastas de PDFs")
    p.add_argument("paths", nargs="+", help="PDF(s) ou pasta(s) com PDFs")
    p.set_defaults(handler=cmd_inspect)

    p = sub.add_parser("text", help="texto completo de páginas, com marcadores")
    p.add_argument("pdf")
    p.add_argument("--pages", help="ex.: 3, 3-7 ou 1,4-6 (padrão: todas)")
    p.set_defaults(handler=cmd_text)

    p = sub.add_parser("preview", help="renderiza páginas com grade de porcentagem (fora do repositório)")
    p.add_argument("pdf")
    p.add_argument("--pages", required=True, help="ex.: 3, 3-7 ou 1,4-6")
    p.add_argument("--dpi", type=int, default=PREVIEW_DPI)
    p.add_argument("--outdir", help=f"pasta temporária fora do repositório (padrão: {PREVIEW_DIR})")
    p.set_defaults(handler=cmd_preview)

    p = sub.add_parser("crop", help="recorta uma região da página em porcentagem")
    p.add_argument("pdf")
    p.add_argument("--page", type=int, required=True)
    p.add_argument("--box", required=True, help="ESQUERDA,TOPO,DIREITA,BASE em %% da página, lidos na prévia")
    p.add_argument("--dpi", type=int, default=DEFAULT_DPI)
    p.add_argument("--padding", type=int, default=DEFAULT_PADDING, help="margem branca após aparar (px)")
    p.add_argument("--no-trim", action="store_true", help="não apara as margens brancas dentro da caixa")
    add_output_options(p)
    p.set_defaults(handler=cmd_crop)

    p = sub.add_parser("render-page", help="salva a página inteira (margens aparadas) como figura")
    p.add_argument("pdf")
    p.add_argument("--page", type=int, required=True)
    p.add_argument("--dpi", type=int, default=DEFAULT_DPI)
    p.add_argument("--padding", type=int, default=DEFAULT_PADDING)
    add_output_options(p)
    p.set_defaults(handler=cmd_render_page)

    p = sub.add_parser("extract-embedded", help="lista ou salva imagens raster embutidas de uma página")
    p.add_argument("pdf")
    p.add_argument("--page", type=int, required=True)
    p.add_argument("--index", type=int, help="índice da imagem na página (veja a listagem sem --index)")
    add_output_options(p, required=False)
    p.set_defaults(handler=cmd_extract_embedded)
    return parser


def main() -> int:
    args = build_parser().parse_args()
    try:
        args.handler(args)
    except CliError as err:
        print(f"Erro: {err}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
