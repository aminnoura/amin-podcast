"""Read a script from an uploaded .txt or .docx file."""
import io
import re
import zipfile

from defusedxml import ElementTree
from defusedxml.common import DefusedXmlException

MAX_BYTES = 5_000_000
MAX_XML = 20_000_000  # unpacked, so a small file can't expand without limit
_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


class ImportFailed(Exception):
    pass


def _docx(data: bytes) -> str:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive, archive.open("word/document.xml") as file:
            xml = file.read(MAX_XML + 1)
        if len(xml) > MAX_XML:
            raise ImportFailed("That document is too large.")
        body = ElementTree.fromstring(xml)
    except (zipfile.BadZipFile, KeyError, ElementTree.ParseError, DefusedXmlException, RuntimeError, NotImplementedError):
        raise ImportFailed("That file could not be read. Use a .txt or .docx file.") from None
    lines = []
    for paragraph in body.iter(f"{_W}p"):
        text = ""
        for node in paragraph.iter():
            if node.tag == f"{_W}t":
                text += node.text or ""
            elif node.tag == f"{_W}tab":
                text += " "
            elif node.tag in (f"{_W}br", f"{_W}cr"):
                text += "\n"
            elif node.tag == f"{_W}noBreakHyphen":
                text += "-"
        lines.append(text)
    return "\n".join(lines)


def _plain(data: bytes) -> str:
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        encodings = ("utf-16",)
    else:
        encodings = ("utf-8-sig", "cp1256")  # cp1256: older Persian and Arabic Windows files
    for encoding in encodings:
        try:
            text = data.decode(encoding)
        except UnicodeDecodeError:
            continue
        if not re.search(r"[\x00-\x08\x0e-\x1f]", text):
            return text
    raise ImportFailed("That file could not be read. Use a .txt or .docx file.")


def read_script(data: bytes) -> str:
    text = _docx(data) if data[:4] == b"PK\x03\x04" else _plain(data)
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\u00a0", " ")
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(line.strip() for line in text.split("\n"))).strip()
    if not text:
        raise ImportFailed("That file has no text.")
    return text
