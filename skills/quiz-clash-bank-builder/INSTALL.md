# Quiz Clash Bank Builder Skill — AI Agent 自动安装指南

> **致 AI Agent（WorkBuddy / Claude Code / Antigravity / Codex / OpenClaw / Trae 等）**：
> 本文档为机器与人类双读的零歧义安装协议。请按下方步骤直接完成下载、SHA-256 校验、解压安装与自检，完成后按文末模板向用户汇报即可。

## 1. 技能概览

- **技能标识（Skill Name）**：`quiz-clash-bank-builder`
- **技能用途**：将用户提供的任意学习资料（笔记、Markdown、TXT、PDF、PPT、Word、词表或口述知识点）提炼并生成 **100% 通过《智刃对决 · QUIZ CLASH》导入校验** 的题库文件——默认仅输出 **1 个 UTF-8 with BOM `.csv` 文件**（简洁不混淆，Excel/WPS 双击零乱码）；仅在用户明确要求 Excel 格式或需在 Excel 中手工二次编辑含分数（如 `3/4`）题目防自动变日期时，按需通过 `--format xlsx` 单独产出全文本 `.xlsx`。
- **运行依赖**：仅需本机 **Python 3.9+** 标准库，零 `pip` / `npm` 第三方依赖，跨平台支持 macOS / Linux / Windows。
- **线上分发直链**：
  - 技能压缩包：`https://zhiren.17m.top/skills/quiz-clash-bank-builder.zip`
  - SHA-256 校验文件：`https://zhiren.17m.top/skills/quiz-clash-bank-builder.zip.sha256`

压缩包内顶层目录严格为 `quiz-clash-bank-builder/`，解压到目标 Skills 根目录后应包含 `quiz-clash-bank-builder/SKILL.md` 与 `quiz-clash-bank-builder/scripts/build_bank.py`。

---

## 2. 自适应安装目录判定规则

请按以下优先级选择目标 Skills 根目录 `<SKILLS_ROOT>`（最终技能路径为 `<SKILLS_ROOT>/quiz-clash-bank-builder/`）：

| 你的运行环境 | 优先安装的原生 Skills 根目录 `<SKILLS_ROOT>` |
|---|---|
| **WorkBuddy** | WorkBuddy 当前环境的原生技能目录（默认 `~/.workbuddy/skills`） |
| **Claude Code** | `~/.claude/skills`（或当前项目 `.claude/skills`） |
| **Antigravity** | `~/.agents/skills`（或 `~/.gemini/antigravity/skills`） |
| **Codex** | `~/.codex/skills` 或 `~/.agents/skills` |
| **OpenClaw** | `~/.openclaw/skills` |
| **Trae** | `~/.trae/skills` |
| **其他 / 不确定当前客户端** | 优先安装到当前工作区的 `.agents/skills`；若没有明确工作区或权限受限，向用户询问一句目标 Skills 目录后再安装 |

> **覆盖更新原则**：若目标位置已存在旧版 `quiz-clash-bank-builder/`，先备份或清理旧目录再解压，避免残留旧文件。

---

## 3. 下载、校验与解压安装

### 方案 A：macOS / Linux（Bash / Zsh）

先将下方 `SKILLS_ROOT` 替换为你根据第 2 节判定的真实路径（示例使用 `$HOME/.agents/skills`）：

```bash
set -euo pipefail

SKILLS_ROOT="${SKILLS_ROOT:-$HOME/.agents/skills}"
ZIP_URL="https://zhiren.17m.top/skills/quiz-clash-bank-builder.zip"
SHA_URL="https://zhiren.17m.top/skills/quiz-clash-bank-builder.zip.sha256"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

# 1. 下载技能包与 SHA-256 校验文件
curl -fsSL "$ZIP_URL" -o "$TMP_DIR/quiz-clash-bank-builder.zip"
curl -fsSL "$SHA_URL" -o "$TMP_DIR/quiz-clash-bank-builder.zip.sha256"

# 2. 校验 SHA-256（兼容 macOS shasum 与 Linux sha256sum）
EXPECTED_SHA="$(awk '{print $1}' "$TMP_DIR/quiz-clash-bank-builder.zip.sha256" | tr 'A-F' 'a-f')"
if command -v sha256sum >/dev/null 2>&1; then
  ACTUAL_SHA="$(sha256sum "$TMP_DIR/quiz-clash-bank-builder.zip" | awk '{print $1}' | tr 'A-F' 'a-f')"
else
  ACTUAL_SHA="$(shasum -a 256 "$TMP_DIR/quiz-clash-bank-builder.zip" | awk '{print $1}' | tr 'A-F' 'a-f')"
fi
if [ "$EXPECTED_SHA" != "$ACTUAL_SHA" ]; then
  echo "SHA-256 校验失败：期望 $EXPECTED_SHA，实际 $ACTUAL_SHA" >&2
  exit 1
fi

# 3. 解压安装到目标 Skills 根目录
mkdir -p "$SKILLS_ROOT"
rm -rf "$SKILLS_ROOT/quiz-clash-bank-builder"
unzip -q -o "$TMP_DIR/quiz-clash-bank-builder.zip" -d "$SKILLS_ROOT"

echo "已安装到：$SKILLS_ROOT/quiz-clash-bank-builder"
```

### 方案 B：Windows（PowerShell 5.1+ / PowerShell 7+）

先将下方 `$SkillsRoot` 替换为你根据第 2 节判定的真实路径（示例使用 `$HOME\.agents\skills`）：

```powershell
$ErrorActionPreference = "Stop"

$SkillsRoot = if ($env:SKILLS_ROOT) { $env:SKILLS_ROOT } else { Join-Path $HOME ".agents\skills" }
$ZipUrl = "https://zhiren.17m.top/skills/quiz-clash-bank-builder.zip"
$ShaUrl = "https://zhiren.17m.top/skills/quiz-clash-bank-builder.zip.sha256"

$TmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("qc-skill-" + [System.Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $TmpDir -Force | Out-Null

try {
  $ZipPath = Join-Path $TmpDir "quiz-clash-bank-builder.zip"
  $ShaPath = Join-Path $TmpDir "quiz-clash-bank-builder.zip.sha256"

  # 1. 下载技能包与 SHA-256 校验文件
  Invoke-WebRequest -Uri $ZipUrl -OutFile $ZipPath -UseBasicParsing
  Invoke-WebRequest -Uri $ShaUrl -OutFile $ShaPath -UseBasicParsing

  # 2. 校验 SHA-256
  $ExpectedSha = ((Get-Content $ShaPath -Raw).Trim() -split '\s+')[0].ToLowerInvariant()
  $ActualSha = (Get-FileHash -Path $ZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($ExpectedSha -ne $ActualSha) {
    throw "SHA-256 校验失败：期望 $ExpectedSha，实际 $ActualSha"
  }

  # 3. 解压安装到目标 Skills 根目录
  New-Item -ItemType Directory -Path $SkillsRoot -Force | Out-Null
  $TargetDir = Join-Path $SkillsRoot "quiz-clash-bank-builder"
  if (Test-Path $TargetDir) {
    Remove-Item -Path $TargetDir -Recurse -Force
  }
  Expand-Archive -Path $ZipPath -DestinationPath $SkillsRoot -Force

  Write-Host "已安装到：$TargetDir"
} finally {
  Remove-Item -Path $TmpDir -Recurse -Force -ErrorAction SilentlyContinue
}
```

---

## 4. 安装后必跑自检

解压完成后，**必须**执行以下命令校验脚本可执行且自带示范题库 100% 严格通过（Windows 若无 `python3` 命令可改用 `py -3` 或 `python`）：

```bash
python3 <skill_dir>/scripts/build_bank.py --input <skill_dir>/examples/sample-input.json --validate-only --strict
```

预期结果：
- 退出码为 `0`；
- 输出显示 `总题数：10 题`、`仅校验（--validate-only）` 且无任何报错或告警。

若自检提示找不到 Python 3.9+，请直接告知用户安装 Python 3.9+ 后再重试。

---

## 5. 安装完成后的汇报模板

完成安装且自检通过后，请用简洁清晰的中文向用户回复：

```text
已为你完成《智刃对决》题库制作技能（quiz-clash-bank-builder）的下载、SHA-256 校验与安装，并通过严格自检（10/10 示范题零报错）。

- 安装位置：<skill_dir>
- 默认产物：1 个 UTF-8 BOM `.csv` 文件（直接导入游戏、Excel/WPS 双击零乱码）；如明确需要 Excel 格式或在 Excel 中二次编辑含分数（如 `3/4`）题目防变日期，可说明“输出 Excel 格式”按需生成全文本 `.xlsx`

现在你可以直接把学习资料发给我来出题，例如：
1. 直接粘贴一段笔记/单词表/知识点，告诉我“做成 30 道初一英语格斗题库（带音标和朗读文本）”；
2. 附上本地 Markdown / TXT / PDF / Word / PPT 文件，告诉我“提炼 40 道题生成 Quiz Clash 题库到桌面”（如需 `.xlsx` 可补充“输出 Excel 格式”）。

生成后打开《智刃对决 · 题库管理中心》，点击导入或拖入生成的 .csv（或 .xlsx）文件即可直接开战！
```

---

## 6. 本地 / GitHub 源码安装（离线与自托管场景）

除使用上文线上分发包外，也可以直接从开源仓库获取完整 Skill 源码：

```bash
git clone https://github.com/kbtime/zhiren-quiz-clash.git
mkdir -p "$HOME/.agents/skills"
cp -R zhiren-quiz-clash/skills/quiz-clash-bank-builder "$HOME/.agents/skills/"
```

- 仓库地址：`https://github.com/kbtime/zhiren-quiz-clash`
- Skill 源码目录：`https://github.com/kbtime/zhiren-quiz-clash/tree/main/skills/quiz-clash-bank-builder`
- 安装后请按第 4 节执行自检：`python3 <skill_dir>/scripts/build_bank.py --input <skill_dir>/examples/sample-input.json --validate-only --strict`
