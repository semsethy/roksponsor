"""Text from a PDF, used only to check quotes. The model reads the PDF itself, so a scanned PDF still works: it just has no text to check against."""
import io

import anyio
from pypdf import PdfReader

MAX_PAGES = 80


def _pages(pdf: bytes) -> list[tuple[int, str]]:
    try:
        r = PdfReader(io.BytesIO(pdf))
        out = []
        for i, p in enumerate(r.pages[:MAX_PAGES], 1):
            out.append((i, (p.extract_text() or "").strip()))
        return out
    except Exception:  # a damaged or hostile PDF must not take the request down
        return []


async def pdf_pages(pdf: bytes) -> list[tuple[int, str]]:
    return await anyio.to_thread.run_sync(_pages, pdf)


def looks_like_pdf(b: bytes) -> bool:
    return b[:5] == b"%PDF-"
