"""Sam_Worker client seam (design section 8).

Only the Protocol and the error type live here. The real client, which starts
`pipeline.sam_worker` in `pipeline/.venv-sam`, arrives in task 5. A Separator
that uses a client raises `SamWorkerError` from `instruments()`; `night.py`
then fails only the Instrument_Stems of that Side (`sam-worker-failed`).
"""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from .separator import Audio, ChunkSettings, InstrumentRequest, InstrumentResult

SAM_WORKER_FAILED = "sam-worker-failed"


class SamWorkerError(Exception):
    """The worker exited non-zero, timed out or sent a bad reply.

    `detail` is `exit <code>: <first error line>`, `timeout` or
    `exit <code>: bad-reply`. It never holds a path.
    """

    code = SAM_WORKER_FAILED

    def __init__(self, detail: str = "") -> None:
        super().__init__(detail)
        self.detail = detail


@runtime_checkable
class SamClient(Protocol):
    def generate(
        self,
        band: Audio,
        requests: list[InstrumentRequest],
        settings: ChunkSettings,
    ) -> list[InstrumentResult]:
        """One worker run for every request of one Side. Raises SamWorkerError."""
        ...
