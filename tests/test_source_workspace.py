import pytest

from scripts.check_distribution import RUNTIME_FILES, check_paths
from VERIFY_PACKAGE import source_files


def test_local_codex_environment_stays_out_of_source_archive(tmp_path):
    local = tmp_path / ".codex" / "environments" / "environment.toml"
    local.parent.mkdir(parents=True)
    local.write_text("local = true", encoding="utf-8")
    public = tmp_path / "pyproject.toml"
    public.touch()
    assert list(source_files(tmp_path)) == [public]


def test_distribution_rejects_local_tool_settings_and_requires_brand_asset():
    with pytest.raises(SystemExit):
        check_paths({".codex/environments/environment.toml"})
    assert "service/static/caseproof.svg" in RUNTIME_FILES


def test_distribution_requires_saved_report_modules():
    assert {
        "service/api/report_responses.py",
        "service/evaluation/coverage.py",
        "service/evaluation/day_comparison.py",
    } <= RUNTIME_FILES
