"""Source traversal must stop at the public package boundary."""

import hashlib
import json
import os
from pathlib import Path

import pytest

from VERIFY_PACKAGE import MANIFEST, snapshot, source_files, verify


def _write(root, name, content=b"synthetic"):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)
    return path


def _block_listing(monkeypatch, blocked, error=AssertionError):
    # pathlib lists with either function, depending on Python version and API.
    def guard(listing):
        def checked(path="."):
            if isinstance(path, (str, Path)) and Path(path) in blocked:
                raise error(f"Unexpected directory enumeration: {path}")
            return listing(path)

        return checked

    monkeypatch.setattr(os, "scandir", guard(os.scandir))
    monkeypatch.setattr(os, "listdir", guard(os.listdir))


def test_excluded_trees_are_never_opened(tmp_path, monkeypatch):
    excluded = {
        ".git",
        ".venv",
        ".runtime",
        "reports",
        "nested/node_modules",
        "nested/module.egg-info",
        "desktop/CaseProof.Desktop/bin",
        "desktop/CaseProof.Desktop/nested/obj",
        "datasets/PRIVATE_GOLD",
        "datasets/holdout-private",
        "nested/Gold.Private.Synthetic",
    }
    for folder in excluded:
        _write(tmp_path, folder + "/subtree/data")
    public = _write(tmp_path, "nested/public.txt")
    _block_listing(monkeypatch, {tmp_path / name for name in excluded})
    assert list(source_files(tmp_path)) == [public]


def test_public_file_selection_path_order_and_manifest_contract(tmp_path):
    public = [
        "z.txt",
        "a.md",
        "a/inside.txt",
        "a-branch/inside.txt",
        "docs/" + MANIFEST,
        ".github/workflows/test.yml",
        "desktop/other/bin/source.cs",
        "desktop/CaseProof.Desktop/bin-template/source.cs",
        "public/obj/source.py",
        "private-notes/fixture.txt",
        "public.pyc/source.txt",
    ]
    for name in public:
        _write(tmp_path, name, name.encode())
    for name in [
        "notes.pyc",
        "notes.pyo",
        "private/answers.json",
        "foo/gold.private.json",
        "foo/component.egg-info",
        "foo/build",
        "desktop/CaseProof.Desktop/obj",
    ]:
        _write(tmp_path, name)
    ordered = sorted(tmp_path / name for name in public)
    expected = {name: hashlib.sha256(name.encode()).hexdigest() for name in public}
    manifest = {"schema": "caseproof.source-manifest.v1", "sha256": expected}
    _write(tmp_path, MANIFEST, json.dumps(manifest).encode())

    selected = snapshot(tmp_path)
    assert list(selected) == [p.relative_to(tmp_path).as_posix() for p in ordered]
    assert selected == expected
    assert verify(tmp_path) == ([], len(public))


def test_unreadable_public_directory_cannot_silently_disappear(tmp_path, monkeypatch):
    folder = _write(tmp_path, "visible/readme.md").parent
    _block_listing(monkeypatch, {folder}, PermissionError)
    with pytest.raises(PermissionError, match="visible"):
        list(source_files(tmp_path))


@pytest.mark.parametrize("directory", [True, False], ids=["directory", "file"])
def test_public_symlinks_fail_even_before_extension_filter(tmp_path, directory):
    root = tmp_path / "source"
    root.mkdir()
    external = _write(tmp_path, "outside/data")
    link = root / ("alias" if directory else "alias.pyc")
    try:
        link.symlink_to(external.parent if directory else external, directory)
    except OSError as exc:
        if getattr(exc, "winerror", None) == 1314:
            pytest.skip("Windows account cannot create symlinks")
        raise
    with pytest.raises(ValueError, match="Symlink.*alias"):
        list(source_files(root))


@pytest.mark.skipif(os.name != "nt", reason="Windows directory junction")
def test_public_junction_is_rejected_before_enumeration(tmp_path, monkeypatch):
    import _winapi

    root = tmp_path / "source"
    root.mkdir()
    external = _write(tmp_path, "outside/data").parent
    link = root / "alias"
    _winapi.CreateJunction(str(external), str(link))
    _block_listing(monkeypatch, {link})
    with pytest.raises(ValueError, match="Junction.*alias"):
        list(source_files(root))
