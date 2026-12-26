"""Pin the sidecar's verification and packaging to its supported interpreter."""

from __future__ import annotations

import sys
import tomllib
from pathlib import Path


def test_supported_python_runtime_and_package_metadata():
    assert sys.version_info[:2] == (3, 11), "Sidecar verification requires CPython 3.11."
    assert sys.implementation.name == "cpython"
    metadata = tomllib.loads((Path(__file__).resolve().parents[1] / "pyproject.toml").read_text(encoding="utf-8"))
    assert metadata["project"]["requires-python"] == ">=3.11,<3.12"
