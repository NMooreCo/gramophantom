"""Entry point for `python -m pipeline`. Imports night lazily."""
import sys


def run() -> int:
    from pipeline import night

    return night.main()


if __name__ == "__main__":
    sys.exit(run())
