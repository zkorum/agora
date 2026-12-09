from __future__ import annotations

from html import escape
from html.parser import HTMLParser


class HtmlTranslationParts(HTMLParser):
    """Keep the document structure locally when the HTML exceeds the provider's limit."""

    def __init__(self, html: str, *, text_limit: int) -> None:
        super().__init__(convert_charrefs=True)
        self.texts: list[str] = []
        self._parts: list[str | int] = []
        self._text_limit = text_limit
        self.feed(html)
        self.close()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._parts.append(f"<{tag}>")

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._parts.append(f"<{tag}/>")

    def handle_endtag(self, tag: str) -> None:
        self._parts.append(f"</{tag}>")

    def handle_data(self, data: str) -> None:
        start = 0
        while start < len(data):
            end = min(start + self._text_limit, len(data))
            if end < len(data):
                boundary = data.rfind(" ", start, end)
                if boundary > start:
                    end = boundary + 1
            piece = data[start:end]
            start = end
            text = piece.strip()
            if not text:
                self._parts.append(piece)
                continue
            # Providers need not preserve surrounding spaces, especially between inline marks.
            self._parts.append(piece[: len(piece) - len(piece.lstrip())])
            self._parts.append(len(self.texts))
            self.texts.append(text)
            self._parts.append(piece[len(piece.rstrip()) :])

    def render(self, translations: list[str]) -> str:
        return "".join(
            escape(translations[part], quote=False) if isinstance(part, int) else part
            for part in self._parts
        )
