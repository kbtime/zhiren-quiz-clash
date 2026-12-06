#!/usr/bin/env python3
# Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
# SPDX-License-Identifier: CC-BY-NC-SA-4.0
"""Deterministic offline distribution packager for 智刃对决 · QUIZ CLASH.

Builds ``release-artifacts/quiz-clash-offline-v<version>.zip`` from the single-file
``dist-offline/index.html`` build, plus a ``.sha256`` checksum file. Uses only the
Python 3 standard library (zero third-party dependencies).

Usage:
    python3 scripts/package-offline-bundle.py
    python3 scripts/package-offline-bundle.py --build
    npm run package:offline
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import List, Optional, Sequence, Tuple

FIXED_ZIP_TIME = (2026, 1, 1, 0, 0, 0)
TOP_DIR_TEMPLATE = "quiz-clash-offline-v{version}"
HTML_NAME = "智刃对决-直接双击打开.html"
GUIDE_NAME = "使用指南.html"
README_NAME = "使用说明.txt"
SAMPLE_DIR = "示例题库模板"
FIXED_AUTHOR = "lhong"
FIXED_AUTHOR_DISPLAY = "廖宏（lhong）"
FIXED_WECHAT_ACCOUNT = "宏大大的AI幻觉"
FIXED_LICENSE = "CC BY-NC-SA 4.0"

EXCLUDED_NAMES = {".DS_Store", "Thumbs.db"}


def configure_utf8_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (AttributeError, OSError, ValueError):
                pass


def read_version(repo_root: Path) -> str:
    package = json.loads((repo_root / "package.json").read_text(encoding="utf-8"))
    version = str(package.get("version") or "").strip()
    if not version:
        raise ValueError("package.json 缺少有效的 version 字段")
    return version


def usage_guide(version: str) -> str:
    return f"""智刃对决 · QUIZ CLASH 离线解压版 使用说明
版本：v{version}
版权与作者：本系统由{FIXED_AUTHOR_DISPLAY}独立设计并开发完成 · Copyright (c) 2026 廖宏 (lhong) · 欢迎关注微信公众号【{FIXED_WECHAT_ACCOUNT}】获取更新与更多服务
版权：Copyright (c) 2026 {FIXED_AUTHOR}
协议：{FIXED_LICENSE}（知识共享 署名-非商业性使用-相同方式共享 4.0 国际）

可双击《{GUIDE_NAME}》查看图文版完整手册（8 大模块：快速上手 / 首页功能 / 备战大厅 /
对战机制 / PVE 拟人 AI / 题库管理 / AI 一键出题 / FAQ 与授权），也可在游戏首页右上角
点击「使用指南」随时打开同一份在线交互版指南。

================================================================================
一、电脑 / 希沃触控大屏 双击打开步骤
================================================================================
1. 将本压缩包解压到任意本地文件夹（例如桌面或 D 盘）。
2. 双击「{HTML_NAME}」即可在浏览器中直接打开，无需联网、无需安装任何软件。
3. 若双击后由其他程序打开或提示选择应用，请右键选择「打开方式」→ Chrome / Edge。
4. 教室希沃等触控大屏建议：打开后按 F11（或点击右上角「大屏全屏」）进入全屏，
   获得最佳的双人触控体验。
5. 本版本为单文件内联构建，所有角色图、音频与样式均已打包进 HTML，
   file:// 本地双击打开不会产生外部资源请求，断网也能完整游玩。

================================================================================
二、双人键盘 / 触屏按键说明
================================================================================
· 玩家 1（左侧）：A / S / D / F 选择四个选项，W 键引爆必杀。
· 玩家 2（右侧）：J / K / L / ; 选择四个选项，I 键引爆必杀。
· Esc：暂停 / 防偷看；再次 Esc 或点击继续恢复对局。
· 触屏设备：双方可直接点击各自半屏的选项按钮与必杀能量球，支持多点触控。
· 答题正确出招连击，满 4 格能量后可手动引爆必杀；答错会短暂锁盘并回血。

================================================================================
三、自定义题库导入指南（.csv / .xlsx / .json）
================================================================================
1. 在首页进入「题库管理中心」，点击「+ 导入新题库」或虚线上传框选择文件。
2. 支持格式：
   - .xlsx：推荐模板列顺序为「题目 / 选项A / 选项B / 选项C / 选项D / 答案」，
     可选「朗读文本 / 标签 / 难度 / 解析 / 音标」。
   - .csv：UTF-8（含 BOM 亦可）逗号分隔，列顺序同上，适合 Excel / WPS 直接导出。
   - .json：标准题库 JSON，可参考「{SAMPLE_DIR}/sample-bank.csv」转换后的结构。
3. 答案列请填写 A / B / C / D；每套题库至少需要 4 道有效题目才能用于对战。
4. 导入后会进行重名与题干查重、格式校验并给出逐行错误定位，确认后即可在对战
   大厅中选择该自定义题库。

================================================================================
四、在 file:// 下如何防止题库丢失（强烈建议）
================================================================================
· 浏览器对本地 file:// 页面的存储空间有限，清理浏览器数据、重装系统、移动文件
  夹或更换电脑都可能导致自定义题库丢失。
· 强烈建议每次整理完题库后，在「题库管理中心 → 备份 / 迁移」中执行
  「全量备份导出」，将生成的 .json 备份文件单独保存到网盘或 U 盘。
· 换电脑或重装后，在同一入口选择「恢复备份」并导入该 .json 即可完整还原
  （导入校验完全向后兼容旧版本备份）。
· 示例题库模板位于「{SAMPLE_DIR}/」目录，可先导入体验再替换为自有内容。

================================================================================
五、AI 制题 Skill 开源仓库说明
================================================================================
· 本项目附带零依赖的 AI 制题 Skill（quiz-clash-bank-builder），可让 AI 根据
  笔记、Markdown、TXT、PDF、Word 等资料批量生成 100% 通过导入校验的题库。
· Skill 源码与安装说明：
  https://github.com/kbtime/zhiren-quiz-clash/tree/main/skills/quiz-clash-bank-builder
· 在线体验与最新版本：
  https://zhiren.17m.top/
· 国内高速下载中心（免翻墙，首选）：
  https://zhiren.17m.top/downloads/
· 离线解压包国内直链：
  https://zhiren.17m.top/downloads/quiz-clash-offline-latest.zip
· 源码打包国内直链：
  https://zhiren.17m.top/downloads/quiz-clash-source-latest.zip
· 海外 / 开源镜像（GitHub Releases）：
  https://github.com/kbtime/zhiren-quiz-clash/releases/latest

================================================================================
六、授权边界说明
================================================================================
Copyright (c) 2026 {FIXED_AUTHOR} · {FIXED_LICENSE}

允许：
  · 个人学习与自用；
  · 家庭亲子非商业使用；
  · 学校 / 机构教师在课堂中直接面向学生免费教学使用；
  · 非商业学术研究。
强传染（ShareAlike）：
  · 任何修改、二次开发或重新分发，必须继续以 {FIXED_LICENSE} 相同协议
    公开源码，并完整保留原作者 {FIXED_AUTHOR} 的版权署名与声明。
禁止商业使用（NonCommercial）：
  · 严禁直接或变相售卖本软件或其衍生版本；
  · 严禁嵌入收费教育产品、SaaS、付费课程平台；
  · 严禁用于商业外包开发；
  · 严禁抹除或篡改 {FIXED_AUTHOR} 版权信息。
如需商业授权，须单独联系 {FIXED_AUTHOR}。完整协议见压缩包内 LICENSE 文件。
"""


def should_skip(path: Path) -> bool:
    return path.name in EXCLUDED_NAMES or path.name.startswith("._")


def collect_entries(
    repo_root: Path,
    version: str,
    dist_html: Optional[Path] = None,
) -> List[Tuple[str, Path]]:
    top = TOP_DIR_TEMPLATE.format(version=version)
    dist_html = dist_html if dist_html is not None else repo_root / "dist-offline" / "index.html"
    license_file = repo_root / "LICENSE"
    notice_file = repo_root / "NOTICE"
    sample_csv = repo_root / "skills" / "quiz-clash-bank-builder" / "examples" / "sample-bank.csv"
    sample_xlsx = repo_root / "skills" / "quiz-clash-bank-builder" / "examples" / "sample-bank.xlsx"

    entries: List[Tuple[str, Path]] = [
        (f"{top}/{HTML_NAME}", dist_html),
        (f"{top}/{GUIDE_NAME}", repo_root / "oss" / "user-guide.html"),
        (f"{top}/{SAMPLE_DIR}/sample-bank.csv", sample_csv),
        (f"{top}/{SAMPLE_DIR}/sample-bank.xlsx", sample_xlsx),
        (f"{top}/LICENSE", license_file),
        (f"{top}/NOTICE", notice_file),
    ]
    missing = [str(path.relative_to(repo_root)) for _, path in entries if not path.is_file()]
    if missing:
        raise FileNotFoundError("缺少打包所需文件：\n  - " + "\n  - ".join(missing))
    return entries


def build_offline(repo_root: Path, npm_bin: str) -> None:
    print("[package-offline] 正在执行离线构建：npm run build:offline")
    subprocess.run([npm_bin, "run", "build:offline"], cwd=str(repo_root), check=True)


def package_bundle(
    repo_root: Path,
    out_dir: Path,
    dist_html: Optional[Path] = None,
) -> Tuple[Path, str, int]:
    version = read_version(repo_root)
    top = TOP_DIR_TEMPLATE.format(version=version)
    out_dir.mkdir(parents=True, exist_ok=True)
    zip_path = out_dir / f"quiz-clash-offline-v{version}.zip"

    entries = collect_entries(repo_root, version, dist_html)
    members: List[Tuple[str, bytes]] = [
        (f"{top}/{README_NAME}", usage_guide(version).encode("utf-8")),
    ]
    for arcname, source in entries:
        if should_skip(source):
            continue
        members.append((arcname, source.read_bytes()))
    # Deterministic member order keeps repeated packaging byte-identical.
    members.sort(key=lambda item: item[0])

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for arcname, payload in members:
            info = zipfile.ZipInfo(arcname, date_time=FIXED_ZIP_TIME)
            info.create_system = 3
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, payload)

    digest = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    sha_path = out_dir / f"quiz-clash-offline-v{version}.zip.sha256"
    sha_path.write_text(f"{digest}  {zip_path.name}\n", encoding="utf-8")
    return zip_path, digest, zip_path.stat().st_size


def build_arg_parser(repo_root: Path) -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="package-offline-bundle.py",
        description="将 dist-offline/index.html 打包为可直接解压使用的离线发行 zip（含使用说明、示例题库、LICENSE 与 NOTICE）。",
    )
    parser.add_argument("--build", action="store_true", help="打包前自动执行 npm run build:offline")
    parser.add_argument("--dist", default=str(repo_root / "dist-offline" / "index.html"), help="离线单文件 HTML 路径")
    parser.add_argument("--outdir", default=str(repo_root / "release-artifacts"), help="发行产物输出目录")
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    configure_utf8_stdio()
    repo_root = Path(__file__).resolve().parent.parent
    parser = build_arg_parser(repo_root)
    args = parser.parse_args(argv)

    dist_html = Path(args.dist)
    if args.build or not dist_html.is_file():
        try:
            build_offline(repo_root, shutil.which("npm") or "npm")
        except (subprocess.CalledProcessError, FileNotFoundError) as exc:
            print(f"[package-offline] 离线构建失败：{exc}", file=sys.stderr)
            return 1

    if not dist_html.is_file():
        print(
            "[package-offline] 未找到 dist-offline/index.html。\n"
            "请先执行 npm run build:offline，或使用 --build 自动构建。",
            file=sys.stderr,
        )
        return 2

    try:
        zip_path, digest, size = package_bundle(repo_root, Path(args.outdir), dist_html)
    except (FileNotFoundError, OSError, ValueError) as exc:
        print(f"[package-offline] 打包失败：{exc}", file=sys.stderr)
        return 1

    version = read_version(repo_root)
    print(f"[package-offline] 已生成离线发行包：{zip_path}")
    print(f"[package-offline] 版本：v{version}")
    print(f"[package-offline] 体积：{size:,} bytes ({size / 1024 / 1024:.2f} MiB)")
    print(f"[package-offline] SHA-256：{digest}")
    print(f"[package-offline] 校验文件：{zip_path}.sha256")
    return 0


if __name__ == "__main__":
    sys.exit(main())
