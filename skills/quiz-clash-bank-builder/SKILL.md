---
name: quiz-clash-bank-builder
description: >-
  为《智刃对决 · QUIZ CLASH》制作 100% 符合导入校验规范的自定义题库（默认输出单个 UTF-8 BOM .csv，按需支持 --format xlsx 输出全文本 .xlsx）。
  支持从本地文档（Markdown / TXT / PDF / PPT / Word / 笔记）、网页摘要、拍照转文字或口述知识点提炼快节奏四选一格斗题目，
  并通过纯 Python 3 零依赖脚本 build_bank.py 强校验后输出。
  Use when creating, converting, or validating custom quiz banks (.csv default, optional .xlsx) for Quiz Clash
  from study notes, documents, web summaries, OCR text, or dictated topics.
---

# Quiz Clash Bank Builder（《智刃对决 · QUIZ CLASH》题库制作技能）

本 Skill 适用于 **Claude Code / Antigravity / Codex / OpenClaw / Trae** 等主流本地 Agent。它负责将任意学习资料转化为适配双人快节奏知识格斗的高质量题库，并通过确定性脚本**默认只输出 1 个零报错的 UTF-8 BOM `.csv` 文件**（仅在用户明确要求 Excel 或需在 Excel 中手工二次编辑含分数题目时，按需显式传 `--format xlsx` 单独产出 `.xlsx`）。

---

## 核心硬红线（严禁违反）

1. **严禁手写原始 CSV / XLSX 文件**：
   - Agent **只允许**将题目整理为结构化中间 JSON，然后**必须**调用本 Skill 自带的 `python3 scripts/build_bank.py` 完成全量校验与文件写入。
   - 原因：手写 CSV 极易出现引号未转义、缺 UTF-8 BOM 导致 Windows 乱码；手写/随手导出 Excel 极易把 `3/4`、`1-2` 改成日期或吞掉 `007` 前导零，或混入 `=` 公式导致游戏 `FORMULA` 拒收。
2. **零外部依赖**：
   - `scripts/build_bank.py` 100% 仅使用 Python 3 标准库（兼容 Python 3.9+ / macOS / Linux / Windows），严禁要求用户 `pip install` 或 `npm install`。
3. **11 列标准协议**：
   - 输出表格严格采用与游戏解析器 `src/storage/bankParser.ts` 完全一致的 11 列标准表头（前 6 列必填）：
     `题目, 选项A, 选项B, 选项C, 选项D, 答案, 朗读文本, 音标, 标签, 难度, 解析`
   - 完整字段规范、别名映射与报错码见 [references/schema.md](references/schema.md)。

---

## 支持的输入源

可接受用户提供的任意学习材料：
- **本地文档**：Markdown（`.md`）、纯文本（`.txt`）、PDF、PPT/PPTX、Word（`.docx`）、复习提纲、错题笔记；
- **网页/文章摘要**：用户粘贴的课程讲义、科普文章、知识点总结；
- **拍照转文字（OCR）**：课本/笔记/试卷照片提取的文本；
- **口述需求**：例如「帮我出一套 40 题的初二物理光学快答题」「根据人教版五年级英语 Unit 3 词汇出 35 题」。

---

## 格斗快节奏出题规范

《智刃对决》是毫秒级抢答 + 手机横屏（`844×360`）与希沃大屏双人同屏对战，出题必须遵循以下铁律：

### 1. 严禁位置依赖选项（红线）
- **绝对禁止**出现「以上全对 / 以上全错 / 以上均正确 / 以上均错误 / A 和 B 都对 / B 和 C / 仅 A / 仅 B / All of the above / None of the above」等依赖选项顺序的表述。
- **原因**：游戏发题器在每道题登场时都会**自动随机打乱 A/B/C/D 位置**，任何位置引用都会瞬间变成错题。

### 2. 快答字数控制
- **题干**：建议 `≤ 30` 字（优先 `≤ 24` 字），一眼读懂考点，避免冗长背景段落；
- **选项**：中文建议 `≤ 14` 字，英文建议 `≤ 24` 字符；
- **等长原则**：4 个选项字数尽量相近，杜绝「三短一长选最长」的猜测漏洞。

### 3. 高质量同质干扰项
- 3 个错误选项必须与正确答案**同维度、同词性、同量级**；
- 优先围绕**常见易错点、形近词、概念混淆点、计算典型错漏**设计干扰项，禁止凑数搞笑项。

### 4. 默认题量与难度配比
- **默认单库题量**：`30–50` 题（够打满一局 BO3 不重复；游戏最低硬限制为 `≥ 4` 题）；
- **默认难度配比**：`简单 40% / 中等 40% / 困难 20%`（若用户指定年级、备考目标或纯基础/纯拔高，按用户要求覆盖）；
- **答案分布均衡**：4 个选项字母 `A / B / C / D` 尽量均匀（`≥ 10` 题时单字母严禁超过 `55%`）。

### 5. 外语题库特化规则（关键）
- 游戏内仅当 `朗读文本`（`speechText`）非空，或题干为纯英文单词/短语时，才显示 `EN 朗读` 按钮。
- 因此，凡涉及**中英混合题干**（如 `“accelerate” 的中文意思是？`）或短语/例句考察：
  - **强制**将纯英文词句填入 `朗读文本`（`speechText`）；
  - **补全**规范国际音标填入 `音标`（`phonetic`，如 `/əkˈseləreɪt/`）。

### 6. 防幻觉与版权红线
- **先推解析，再落答案**：生成每一题 JSON 时，先在内部完整推导 `解析`（数理化计算题必须逐步验算），再核对对应选项位置并填入 `答案`（大写 `A`/`B`/`C`/`D`）；
- **严禁以 `=` 开头**：任何字段不得以 `=` 开头（防止被识别为 Excel 公式导致 `FORMULA` 拒收），如写数学等式请用完整题干（例如 `3 + 5 = ?` 而不是 `=3+5`）；
- **版权合规**：仅从用户输入资料中提炼知识点并**原创改写**为适合快答的四选一题目，不照搬受版权保护的原试卷或商业题库原文。

---

## 标准执行工作流

执行每次制题任务时，严格按以下 5 步推进：

### Step 1：明确需求与提取素材
- 读取用户提供的文档/文本/口述要求，确认：
  1. 题库名称（将用于文件名与工作表名）；
  2. 目标受众 / 学科 / 题量（未指定时默认 30–50 题，难度 40% 简单 / 40% 中等 / 20% 困难）；
  3. 输出目录与格式：
     - **默认只产出 1 个 UTF-8 BOM `.csv` 文件**（不额外传 `--format`），避免一次生成两个文件让用户困惑该导入哪一个；
     - **仅当**用户明确要求 Excel 格式，或提醒用户需要在 Excel 中手工二次编辑含分数（如 `3/4`）、区间（`1-2`）或前导零（`007`）的题目以防 Excel 自动变日期/丢零时，才显式传 `--format xlsx` 单独产出 1 个全文本 `.xlsx`（仅在用户明确要求同时保留两种格式时传 `--format both`）。

### Step 2：编写中间结构化 JSON
将原创提炼好的题目写入临时或指定目录下的 JSON 文件（例如 `<out-dir>/_draft_bank.json`），结构示例：

```json
{
  "name": "初一英语核心词汇",
  "questions": [
    {
      "question": "“accelerate” 的中文意思是？",
      "options": ["加速；促进", "减速；放慢", "庆祝；赞美", "积累；收集"],
      "answer": "A",
      "speechText": "accelerate",
      "phonetic": "/əkˈseləreɪt/",
      "tag": "核心动词",
      "difficulty": "困难",
      "explanation": "accelerate 表示“加速、促进”，词根 celer- 意为速度。"
    }
  ]
}
```

> 详见 [examples/sample-input.json](examples/sample-input.json) 与 [references/schema.md](references/schema.md)。

### Step 3：调用确定性校验与构建脚本
定位本 Skill 目录下的 `scripts/build_bank.py`（可用相对 Skill 根目录的路径），默认不传 `--format`（只生成单个 `.csv` 文件），并优先带 `--strict` 运行：

```bash
python3 scripts/build_bank.py \
  --input _draft_bank.json \
  --out-dir ./output \
  --name "初一英语核心词汇" \
  --strict
```

仅当用户明确要求 Excel 格式或需在 Excel 中手工二次编辑含分数（如 `3/4`）的题目防自动变日期时，显式追加 `--format xlsx` 单独产出 1 个 `.xlsx`：

```bash
python3 scripts/build_bank.py \
  --input _draft_bank.json \
  --out-dir ./output \
  --name "小学数学分数专项" \
  --format xlsx \
  --strict
```

常用参数说明：
- `--input <path|->`：输入 JSON 路径，或 `-` 从 stdin 读取；
- `--out-dir <dir>`：输出目录（自动创建）；
- `--name <题库名>`：覆盖 JSON 中的 `name`，用于输出文件名与 Excel Sheet 名；
- `--format csv|xlsx|both`：输出格式，**默认 `csv`**（仅产出 1 个 UTF-8 BOM `.csv` 文件）；按需传 `xlsx` 单独产出全文本 `.xlsx`，或传 `both` 同时产出两种格式；
- `--validate-only`：仅校验并输出统计报告，不写文件；
- `--strict`：将软告警（重复题干、位置依赖选项、超长题干/选项、答案分布失衡）升级为失败。

### Step 4：按精确题号自修直至 0 报错
- 若脚本返回非零退出码，严格依据输出的精确题号（如 `第 12 题`）与错误码修复中间 JSON，重新执行 `build_bank.py`；
- 除非用户明确要求保留超长题干，否则一律追求 `--strict` 全绿 0 告警。

### Step 5：清理中间草稿（按需）并向用户汇报
向用户清晰汇报：
1. 生成的单个 `.csv` 文件路径及大小（如按需传了 `--format xlsx` 或 `--format both`，则如实汇报对应生成的 `.xlsx` / `.csv` 文件）；
2. 题库统计：总题数、难度分布（简单/中等/困难）、答案分布（A/B/C/D）、外语朗读/音标覆盖数；
3. 提醒用户如何导入游戏：
   > 打开《智刃对决 · QUIZ CLASH》→ 点击「题库管理中心」→ 上传生成的 `.csv`（或按需生成的 `.xlsx`）→ 确认预览 0 报错后点击保存入库，即可在备战大厅选用开打！
