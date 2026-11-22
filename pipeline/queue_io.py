"""Queue_File reader (`gramophantom-queue/1`). Standard library only."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

QUEUE_FORMAT = "gramophantom-queue/1"
_SIDE = re.compile(r"^[a-z0-9][a-z0-9-]{0,99}$")


class QueueError(Exception):
    """`code` is queue-missing, queue-invalid-json, queue-unknown-format or queue-invalid."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class QueueEntry:
    side: str
    source_url: str | None = None  # for logging only


@dataclass(frozen=True)
class Queue:
    separate: tuple[QueueEntry, ...]
    transcripts: tuple[QueueEntry, ...]


def _entries(value: object) -> tuple[QueueEntry, ...]:
    if not isinstance(value, list):
        raise QueueError("queue-invalid")
    seen: set[str] = set()
    out: list[QueueEntry] = []
    for item in value:
        side = item.get("side") if isinstance(item, dict) else None
        if not isinstance(side, str) or _SIDE.match(side) is None:
            raise QueueError("queue-invalid")
        if side in seen:
            continue  # a side listed twice in one list is processed once
        seen.add(side)
        url = item.get("sourceUrl")
        out.append(QueueEntry(side, url if isinstance(url, str) else None))
    return tuple(out)


def read(path: str | Path) -> Queue:
    try:
        text = Path(path).read_text(encoding="utf-8")
    except FileNotFoundError:
        raise QueueError("queue-missing") from None
    except (OSError, UnicodeDecodeError):
        raise QueueError("queue-missing") from None
    try:
        data = json.loads(text)
    except ValueError:
        raise QueueError("queue-invalid-json") from None
    if not isinstance(data, dict) or data.get("format") != QUEUE_FORMAT:
        raise QueueError("queue-unknown-format")
    return Queue(_entries(data.get("separate")), _entries(data.get("transcripts")))
