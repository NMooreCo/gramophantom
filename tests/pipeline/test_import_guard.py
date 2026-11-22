"""Importing `pipeline` must not load heavy audio or ML packages (R17.1, R17.4)."""

import subprocess
import sys

HEAVY = ("torch", "librosa", "transformers", "audio_separator")


def test_import_pipeline_loads_no_heavy_packages() -> None:
    code = (
        "import sys, pipeline\n"
        f"heavy = {HEAVY!r}\n"
        "bad = sorted(m for m in sys.modules "
        "if m.split('.')[0] in heavy)\n"
        "print(','.join(bad))\n"
        "sys.exit(1 if bad else 0)\n"
    )
    result = subprocess.run(
        [sys.executable, "-c", code], capture_output=True, text=True
    )
    assert result.returncode == 0, f"heavy modules loaded: {result.stdout}{result.stderr}"
