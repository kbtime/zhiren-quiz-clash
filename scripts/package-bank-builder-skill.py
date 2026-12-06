#!/usr/bin/env python3
# Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
# SPDX-License-Identifier: CC-BY-NC-SA-4.0
"""
Deterministic packager for skills/quiz-clash-bank-builder -> dist-skill/quiz-clash-bank-builder.zip.

Uses 100% Python 3 standard library (zero external dependencies).
"""

from __future__ import annotations

import argparse
import hashlib
import os
import sys
import zipfile
from pathlib import Path
from typing import List, Optional, Sequence

SKILL_DIR_NAME = "quiz-clash-bank-builder"
FIXED_ZIP_TIME = (2026, 1, 1, 0, 0, 0)

REQUIRED_FILES = (
    "SKILL.md",
    "INSTALL.md",
    "README.md",
    "scripts/build_bank.py",
    "references/schema.md",
    "examples/sample-input.json",
    "examples/sample-bank.xlsx",
    "examples/sample-bank.csv",
)

IGNORED_DIR_NAMES = {"__pycache__", ".git", ".pytest_cache", ".mypy_cache", "node_modules"}
IGNORED_FILE_NAMES = {".DS_Store", "Thumbs.db"}
IGNORED_SUFFIXES = (".pyc", ".pyo", ".pyd")


def should_exclude(rel_parts: Sequence[str], filename: str) -> bool:
    for part in rel_parts:
        if part in IGNORED_DIR_NAMES or part.startswith("._"):
            return True
    if filename in IGNORED_FILE_NAMES or filename.startswith("._"):
        return True
    if filename.endswith(IGNORED_SUFFIXES):
        return True
    return False


def configure_utf8_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfig = getattr(stream, "reconfigure", None)
        if callable(reconfig):
            try:
                reconfig(encoding="utf-8", errors="replace")
            except (AttributeError, OSError, ValueError):
                pass


def collect_skill_files(source_dir: Path) -> List[Path]:
    source_root = source_dir.resolve()
    collected: List[Path] = []
    for root, dirs, files in os.walk(source_dir, followlinks=False):
        root_path = Path(root)
        # Prune ignored directories and symlinks in-place and sort deterministically
        dirs[:] = sorted(
            d
            for d in dirs
            if d not in IGNORED_DIR_NAMES
            and not d.startswith("._")
            and not (root_path / d).is_symlink()
        )
        rel_dir = root_path.relative_to(source_dir)
        rel_parts = () if str(rel_dir) == "." else rel_dir.parts
        for fname in sorted(files):
            if should_exclude(rel_parts, fname):
                continue
            file_path = root_path / fname
            if file_path.is_symlink():
                continue
            if not file_path.resolve().is_relative_to(source_root):
                continue
            collected.append(file_path)
    collected.sort(key=lambda p: p.relative_to(source_dir).as_posix())
    return collected


def package_skill(source_dir: Path, output_zip: Path) -> TupleSummary:
    if not source_dir.is_dir():
        raise FileNotFoundError(f"Skill 源目录不存在：{source_dir}")

    files = collect_skill_files(source_dir)
    rel_set = {p.relative_to(source_dir).as_posix() for p in files}
    missing = [req for req in REQUIRED_FILES if req not in rel_set]
    if missing:
        raise FileNotFoundError(f"Skill 目录缺少必要文件：{', '.join(missing)}")

    output_zip.parent.mkdir(parents=True, exist_ok=True)

    arcnames: List[str] = []
    with zipfile.ZipFile(output_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in files:
            rel_posix = file_path.relative_to(source_dir).as_posix()
            arcname = f"{SKILL_DIR_NAME}/{rel_posix}"
            info = zipfile.ZipInfo(arcname, date_time=FIXED_ZIP_TIME)
            info.create_system = 3
            info.compress_type = zipfile.ZIP_DEFLATED
            mode = 0o755 if rel_posix.endswith(".py") else 0o644
            info.external_attr = mode << 16
            zf.writestr(info, file_path.read_bytes())
            arcnames.append(arcname)

    zip_bytes = output_zip.read_bytes()
    sha256 = hashlib.sha256(zip_bytes).hexdigest()
    return TupleSummary(output_zip=output_zip, files=arcnames, size_bytes=len(zip_bytes), sha256=sha256)


class TupleSummary:
    def __init__(self, output_zip: Path, files: List[str], size_bytes: int, sha256: str) -> None:
        self.output_zip = output_zip
        self.files = files
        self.size_bytes = size_bytes
        self.sha256 = sha256


def build_arg_parser(repo_root: Path) -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="package-bank-builder-skill.py",
        description="将 skills/quiz-clash-bank-builder 打包为确定性分发包 dist-skill/quiz-clash-bank-builder.zip。",
    )
    parser.add_argument(
        "--source",
        default=str(repo_root / "skills" / SKILL_DIR_NAME),
        help="Skill 源目录路径（默认 skills/quiz-clash-bank-builder）",
    )
    parser.add_argument(
        "--output",
        default=str(repo_root / "dist-skill" / f"{SKILL_DIR_NAME}.zip"),
        help="输出 zip 路径（默认 dist-skill/quiz-clash-bank-builder.zip）",
    )
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    configure_utf8_stdio()
    repo_root = Path(__file__).resolve().parent.parent
    parser = build_arg_parser(repo_root)
    args = parser.parse_args(argv)

    try:
        summary = package_skill(Path(args.source), Path(args.output))
    except (FileNotFoundError, OSError) as exc:
        print(f"打包失败：{exc}", file=sys.stderr)
        return 1

    print(f"打包完成：{summary.output_zip}")
    print(f"文件数量：{len(summary.files)}")
    print(f"字节大小：{summary.size_bytes:,} bytes")
    print(f"SHA-256 ：{summary.sha256}")
    print("文件清单：")
    for entry in summary.files:
        print(f"  - {entry}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
