import io
import zipfile

import pytest

from podcast.importer import ImportFailed, read_script

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'


def docx(xml, name="word/document.xml"):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(name, xml)
    return data.getvalue()


def test_docx():
    xml = f"<w:document {W}><w:body><w:p><w:r><w:t>رضا: </w:t></w:r><w:r><w:t>سلام</w:t></w:r></w:p><w:p><w:r><w:t>امیر: خوبی؟</w:t></w:r></w:p></w:body></w:document>"
    assert read_script(docx(xml)) == "رضا: سلام\nامیر: خوبی؟"


@pytest.mark.parametrize("data", ["سلام\r\nخوبی".encode(), "\ufeffسلام\nخوبی".encode(), "سلام\nخوبی".encode("utf-16"),
                                  "سلام\nخوبی".encode("cp1256", "replace")])
def test_plain_text(data):
    assert read_script(data).startswith("سلام\n")


BOMB = f'<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><w:document {W}><w:p><w:t>&b;</w:t></w:p></w:document>'


@pytest.mark.parametrize("data", [b"", b"   ", b"\x89PNG\x00\x01\x02", b"PK\x03\x04broken", docx("<a/>", "other.xml"),
                                  docx("not xml"), docx(BOMB), docx("a" * 20_000_100)])
def test_bad_files_are_refused(data):
    with pytest.raises(ImportFailed):
        read_script(data)
