import shutil
import subprocess
from pathlib import Path

import pytest


@pytest.mark.parametrize(
    "script",
    [
        "check_case_review.cjs",
        "check_decision_flow.cjs",
        "check_correction_flow.cjs",
        "check_recovery_target.cjs",
        "check_csv_workbench.cjs",
        "check_evaluation_refresh.cjs",
    ],
)
def test_latest_case_review_handlers(script):
    node = shutil.which("node")
    if not node:
        pytest.skip("Node is unavailable. Case review handlers were not executed.")
    subprocess.run(
        [node, f"scripts/{script}"],
        cwd=Path(__file__).resolve().parents[2],
        check=True,
        timeout=30,
    )
