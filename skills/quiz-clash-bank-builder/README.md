# Quiz Clash Bank Builder Skill（《智刃对决》题库制作技能）

把你的任意学习资料（Markdown、TXT、PDF、PPT、Word、复习笔记、网页摘要或口述知识点），一键交给本地 AI Agent 提炼并生成 **100% 通过《智刃对决 · QUIZ CLASH》导入校验** 的题库文件（默认只输出 1 个 UTF-8 BOM `.csv` 文件，按需可显式切换 `--format xlsx` 产出全文本 `.xlsx`）。

- **零第三方依赖**：内置脚本仅使用 Python 3 标准库（兼容 Python 3.9+ / macOS / Linux / Windows），无需 `pip install` 或 `npm install`。
- **单文件清爽输出 + 防乱码 / 防日期变形**：默认仅产出 **1 个**严格 UTF-8 with BOM + CRLF 的 `.csv`（Windows Excel / WPS 双击零乱码，直接拖入游戏不混淆）；若明确需要 Excel 格式或在 Excel 中手工二次编辑含分数（如 `3/4`）、区间（`1-2`）或前导零（`007`）的题目防自动变日期，可显式传 `--format xlsx` 单独生成全文本 `.xlsx`。
- **快节奏出题品控**：自动拦截缺列、重复选项、非法答案、Excel 公式注入，并告警「以上全对」类位置依赖选项、重复题干与超长文案。

---

## 目录结构

```text
quiz-clash-bank-builder/
├── SKILL.md                  # AI Agent 标准技能指令与出题规范
├── INSTALL.md                # 面向 AI Agent 直读的自动下载、校验、安装与自检指南
├── README.md                 # 本使用说明
├── scripts/
│   └── build_bank.py         # 纯 Python 3 零依赖校验与构建脚本
├── references/
│   └── schema.md             # 11 列完整规范、报错码速查与学科示范
└── examples/
    ├── sample-input.json     # 10 道多学科示范输入 JSON
    ├── sample-bank.xlsx      # 脚本实测生成的标准 Excel 示范题库
    └── sample-bank.csv       # 脚本实测生成的标准 CSV 示范题库
```

---

## 一、安装到你的 AI Agent

将整个 `quiz-clash-bank-builder/` 文件夹解压/复制到对应工具的 Skills 目录中即可（支持项目级或全局用户级）；也可直接把 `INSTALL.md` 链接交给你的 AI Agent 自动完成下载、SHA-256 校验、安装与自检：

| AI Agent / IDE | 全局用户级目录（推荐） | 项目级目录 |
|---|---|---|
| **WorkBuddy** | 原生技能目录（默认 `~/.workbuddy/skills/quiz-clash-bank-builder/`） | `.agents/skills/quiz-clash-bank-builder/` |
| **Claude Code** | `~/.claude/skills/quiz-clash-bank-builder/` | `.claude/skills/quiz-clash-bank-builder/` |
| **Antigravity** | `~/.agents/skills/quiz-clash-bank-builder/`（或 `~/.gemini/antigravity/skills/quiz-clash-bank-builder/`） | `.agents/skills/quiz-clash-bank-builder/` |
| **Codex** | `~/.codex/skills/quiz-clash-bank-builder/` 或 `~/.agents/skills/quiz-clash-bank-builder/` | `.agents/skills/quiz-clash-bank-builder/` |
| **OpenClaw** | `~/.openclaw/skills/quiz-clash-bank-builder/` | `./skills/quiz-clash-bank-builder/` |
| **Trae** | `~/.trae/skills/quiz-clash-bank-builder/` | `.trae/skills/quiz-clash-bank-builder/` |

### 对话使用示例
安装后，直接对你的 AI Agent 说：
- 「用 `quiz-clash-bank-builder` 把这份 `初二物理光学笔记.md` 做成一套 40 题的 Quiz Clash 题库，输出到桌面。」
- 「帮我按人教版七年级上册 Unit 2 单词表制作 35 道 Quiz Clash 英语题库，带音标和朗读文本。」
- 「把这些口算知识点生成 30 道简单为主的小学数学格斗题库（Excel 格式）。」

---

## 二、独立命令行用法（无 AI 也可直接使用）

前提：本机已安装 Python 3.9+（macOS / Linux 通常自带，Windows 可从 python.org 安装）。

### 1. 用自带示例快速体验（默认只输出 1 个 `.csv` 文件）
```bash
python3 quiz-clash-bank-builder/scripts/build_bank.py \
  --input quiz-clash-bank-builder/examples/sample-input.json \
  --out-dir ./output \
  --name "全学科示范题库" \
  --strict
```

如需单独输出全文本 `.xlsx`（例如要在 Excel 中手工二次编辑含 `3/4` 分数的题目防自动变日期），追加 `--format xlsx` 即可。

### 2. 常用参数一览
```bash
python3 scripts/build_bank.py \
  --input <输入JSON路径或-> \
  --out-dir <输出目录> \
  --name <题库名> \
  --format csv           # 可选: csv | xlsx | both（默认 csv，仅输出 1 个 .csv；需 Excel 时显式传 xlsx）
  --validate-only        # 可选: 仅校验并打印统计，不输出文件
  --strict               # 可选: 将软告警（重复题干/位置依赖选项/超长文案/答案失衡）视为失败
```

查看完整帮助：
```bash
python3 scripts/build_bank.py --help
```

---

## 三、导入《智刃对决 · QUIZ CLASH》开打

1. 打开《智刃对决 · QUIZ CLASH》（在线版或单文件离线版）；
2. 进入 **题库管理中心**，点击上传刚才生成的 `.csv`（或按需生成的 `.xlsx`）文件；
3. 确认导入预览区显示 **0 报错**，点击保存入库；
4. 回到 **备战大厅**，为 P1 或 P2 选中新导入的自定义题库，点击开战！
