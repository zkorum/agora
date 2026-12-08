import ntpath
import re
import unicodedata
from datetime import datetime
from urllib.parse import quote

from .tables import ExportMetadata

_UNSAFE_FILENAME_CHARACTERS = re.compile(r'[<>:"/\\|?*]')
_JOINERS = "\u200c\u200d"


def _portable_filename(*, title: str, suffix: str, fallback: str) -> str:
    title = "".join(
        " " if unicodedata.category(char) in {"Cc", "Cf", "Cs"} and char not in _JOINERS else char
        for char in title
    )
    title = " ".join(_UNSAFE_FILENAME_CHARACTERS.sub(" ", title).split()).strip(". " + _JOINERS)
    if ntpath.isreserved(title + suffix):
        title = "_" + title
    # Stay within both the artifact column and common filesystem component limits.
    title = title[: 160 - len(suffix)]
    title = title.encode("utf-8")[: 240 - len(suffix.encode("utf-8"))].decode("utf-8", "ignore")
    title = title.rstrip(". " + _JOINERS) or fallback
    return f"{title}{suffix}"


def filename_and_disposition(*, metadata: ExportMetadata, format_suffix: str) -> tuple[str, str]:
    report_date = datetime.fromisoformat(metadata["computedAt"]).date().isoformat()
    suffix = f" — {report_date}{format_suffix}"
    fallback = f"Activity {metadata['activityId']}"
    title = unicodedata.normalize("NFC", metadata["title"])
    filename = _portable_filename(title=title, suffix=suffix, fallback=fallback)
    ascii_title = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode("ascii")
    ascii_name = _portable_filename(
        title=ascii_title.replace("%", " "), suffix=suffix.replace(" — ", " - "), fallback=fallback
    )
    encoded_name = quote(filename, safe="")
    disposition = f"""attachment; filename="{ascii_name}"; filename*=UTF-8''{encoded_name}"""
    return filename, disposition
