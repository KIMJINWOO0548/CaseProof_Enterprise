"""Verify source-package bytes; hashes are not a signature or a security certificate."""

from __future__ import annotations

import hashlib
import json
import os
import stat
from pathlib import Path

from service.evaluation.datasets import assert_public_artifacts

MANIFEST = 'PACKAGE_MANIFEST_SHA256.json'
IGNORED_DIRS = {'.git', '.codex', '.venv', 'venv', '__pycache__', '.pytest_cache', '.ruff_cache',
                '.mypy_cache', 'reports', 'build', 'dist', 'node_modules', 'archive', '.serena', '.runtime', '.playwright-mcp', 'current'}


def source_files(root: Path):
    """Prune excluded entries before descent and retain the global Path order."""
    pending = [root]
    files = []
    while pending:
        path = pending.pop()
        relative = path.relative_to(root)
        if relative.parts[:2] == ("desktop", "CaseProof.Desktop") and relative.name in (
            "bin",
            "obj",
        ):
            continue
        if relative.name in IGNORED_DIRS or relative.name.endswith(".egg-info"):
            continue
        name = relative.as_posix()
        try:
            assert_public_artifacts([name])
        except ValueError:
            continue

        entry = path.lstat()
        if stat.S_ISLNK(entry.st_mode):
            raise ValueError(f"Symlink is not a release source file: {relative}")
        # Junctions look like ordinary directories to is_symlink() on Windows.
        if os.name == "nt" and entry.st_reparse_tag == stat.IO_REPARSE_TAG_MOUNT_POINT:
            raise ValueError(f"Junction is not a release source directory: {relative}")
        if stat.S_ISDIR(entry.st_mode):
            pending.extend(path.iterdir())
        elif (
            relative.parts
            and stat.S_ISREG(entry.st_mode)
            and name != MANIFEST
            and path.suffix not in {".pyc", ".pyo"}
        ):
            files.append(path)
    files.sort()
    yield from files


def snapshot(root: Path):
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in source_files(root)}


def verify(root: Path):
    expected = json.loads((root / MANIFEST).read_text(encoding='utf-8'))
    if expected.get('schema') != 'caseproof.source-manifest.v1':
        raise ValueError('Unknown manifest schema')
    hashes = expected['sha256']
    if not isinstance(hashes, dict) or any(
        not isinstance(name, str) or Path(name).is_absolute() or '..' in Path(name).parts
        or not isinstance(value, str) or len(value) != 64
        or any(c not in '0123456789abcdef' for c in value)
        for name, value in hashes.items()
    ):
        raise ValueError('Invalid manifest path or hash')
    actual = snapshot(root)
    issues = [f'missing: {p}' for p in sorted(hashes.keys() - actual.keys())]
    issues += [f'added: {p}' for p in sorted(actual.keys() - hashes.keys())]
    issues += [f'changed: {p}' for p in sorted(actual.keys() & hashes.keys()) if actual[p] != hashes[p]]
    return issues, len(actual)


def main():
    try:
        issues, count = verify(Path(__file__).resolve().parent)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise SystemExit(f'PACKAGE_VERIFY_FAIL: {exc}') from exc
    if issues:
        raise SystemExit('PACKAGE_VERIFY_FAIL\n' + '\n'.join(issues))
    print(f'PACKAGE_VERIFY_PASS: {count} source files; not a signature or security audit')


if __name__ == '__main__':
    main()
