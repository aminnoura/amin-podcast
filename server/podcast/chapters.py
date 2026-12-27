"""Chapter marks inside an MP3, as podcast players read them."""
from pathlib import Path

from mutagen.id3 import CHAP, CTOC, ID3, TIT2, CTOCFlags

UTF16 = 1  # the only encoding for Persian that every ID3 version allows


def write_chapters(path: Path, chapters: list[dict], seconds: float) -> None:
    """`chapters` has titles and starts in seconds. Each one lasts until the next."""
    if not chapters:
        return
    ends = [chapter["start"] for chapter in chapters[1:]] + [seconds]
    ids = [f"chp{i}" for i in range(len(chapters))]
    tags = ID3()
    tags.add(CTOC(element_id="toc", flags=CTOCFlags.TOP_LEVEL | CTOCFlags.ORDERED, child_element_ids=ids, sub_frames=[]))
    for element, chapter, end in zip(ids, chapters, ends):
        tags.add(CHAP(element_id=element, start_time=int(chapter["start"] * 1000), end_time=int(end * 1000),
                      sub_frames=[TIT2(encoding=UTF16, text=[chapter["title"]])]))
    tags.save(path, v2_version=3)
