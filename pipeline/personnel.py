"""Personnel strings to instrument requests (task 3.12).

`InstrumentRequest.kind` is the bare slug (`tenor-saxophone`), as defined in
pipeline.separator. The stem's file kind is `instrument-<slug>`; use
`stem_kind(request)` for that.
"""

from __future__ import annotations

import re
from collections.abc import Iterable

from pipeline.separator import InstrumentRequest

_PATTERN = re.compile(r"\(instrumentalist\s*:\s*([^)]+)\)")
_NON_ALNUM = re.compile(r"[^a-z0-9]+")
_SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
MAX_NAME_LENGTH = 40
STEM_PREFIX = "instrument-"


def stem_kind(request: InstrumentRequest) -> str:
    """File-name kind of the stem: `instrument-<slug>`."""
    return STEM_PREFIX + request.kind


def instrument_requests(personnel: Iterable[str]) -> list[InstrumentRequest]:
    """Requests in first-seen order, duplicates merged, bad names skipped."""
    seen: set[str] = set()
    out: list[InstrumentRequest] = []
    for entry in personnel:
        m = _PATTERN.search(entry)
        if m is None:
            continue
        name = m.group(1).strip().lower()
        slug = _NON_ALNUM.sub("-", name).strip("-")
        if not slug or len(slug) > MAX_NAME_LENGTH or not _SLUG.match(slug):
            continue
        if slug in seen:
            continue
        seen.add(slug)
        out.append(InstrumentRequest(kind=slug, prompt=slug.replace("-", " ")))
    return out
