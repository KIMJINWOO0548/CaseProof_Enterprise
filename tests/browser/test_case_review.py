import shutil
import subprocess
from pathlib import Path

import pytest


def test_latest_case_review_handlers():
    node = shutil.which("node")
    if not node:
        pytest.skip("Node is unavailable. Case review handlers were not executed.")
    subprocess.run(
        [node, "scripts/check_case_review.cjs"],
        cwd=Path(__file__).resolve().parents[2],
        check=True,
        timeout=30,
    )
