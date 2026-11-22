"""Shared pytest and Hypothesis configuration for the pipeline tests.

Keep audio generators small: clips of at most 30 s, low sample rates where
the module allows.
"""

from hypothesis import settings

settings.register_profile(
    "pipeline",
    max_examples=100,
    deadline=None,
    derandomize=False,
)
settings.load_profile("pipeline")
