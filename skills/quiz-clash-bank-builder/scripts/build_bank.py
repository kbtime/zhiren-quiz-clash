#!/usr/bin/env python3
# Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
# SPDX-License-Identifier: CC-BY-NC-SA-4.0
"""
Quiz Clash Bank Builder (Zero-Dependency Python 3 Standard Library)

Validates structured question JSON against the exact protocol of
src/storage/bankParser.ts and generates compliant .csv (default single-file
UTF-8 with BOM + CRLF + RFC 4180) and optional .xlsx (OOXML inlineStr text
cells via --format xlsx|both) files.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
import re
import sys
import zipfile
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

TEMPLATE_HEADERS: Tuple[str, ...] = (
    "题目",
    "选项A",
    "选项B",
    "选项C",
    "选项D",
    "答案",
    "朗读文本",
    "音标",
    "标签",
    "难度",
    "解析",
)

ALL_FIELDS: Tuple[str, ...] = (
    "question",
    "optionA",
    "optionB",
    "optionC",
    "optionD",
    "answer",
    "speechText",
    "phonetic",
    "tag",
    "difficulty",
    "explanation",
)

REQUIRED_FIELDS: Tuple[str, ...] = (
    "question",
    "optionA",
    "optionB",
    "optionC",
    "optionD",
    "answer",
)

CHOICE_LABELS: Tuple[str, ...] = ("A", "B", "C", "D")
DIFFICULTY_LABELS: Tuple[str, ...] = ("简单", "中等", "困难")

MIN_QUESTIONS = 4
MAX_DATA_ROWS = 20_000
SOFT_MAX_STEM_LEN = 45
SOFT_MAX_OPTION_LEN = 24
SOFT_IMBALANCE_MIN_QUESTIONS = 10
SOFT_IMBALANCE_RATIO = 0.55

FIELD_LABELS: Dict[str, str] = {
    "question": "题目",
    "optionA": "选项A",
    "optionB": "选项B",
    "optionC": "选项C",
    "optionD": "选项D",
    "answer": "答案",
    "speechText": "朗读文本",
    "phonetic": "音标",
    "tag": "标签",
    "difficulty": "难度",
    "explanation": "解析",
}

# 100% aligned with HEADER_ALIASES in src/storage/bankParser.ts
HEADER_ALIASES: Dict[str, str] = {
    "题目": "question",
    "题干": "question",
    "问题": "question",
    "question": "question",
    "stem": "question",
    "选项a": "optionA",
    "optiona": "optionA",
    "a": "optionA",
    "选项b": "optionB",
    "optionb": "optionB",
    "b": "optionB",
    "选项c": "optionC",
    "optionc": "optionC",
    "c": "optionC",
    "选项d": "optionD",
    "optiond": "optionD",
    "d": "optionD",
    "答案": "answer",
    "正确答案": "answer",
    "answer": "answer",
    "correct": "answer",
    "朗读文本": "speechText",
    "语音": "speechText",
    "朗读": "speechText",
    "speechtext": "speechText",
    "speech": "speechText",
    "标签": "tag",
    "知识点": "tag",
    "tag": "tag",
    "难度": "difficulty",
    "difficulty": "difficulty",
    "解析": "explanation",
    "答案解析": "explanation",
    "explanation": "explanation",
    "音标": "phonetic",
    "phonetic": "phonetic",
}

_EDGE_WS_RE = re.compile(r"^[\s\u3000]+|[\s\u3000]+$")
_HEADER_STRIP_RE = re.compile(r"[\s_-]+")
_LETTER_ANSWER_RE = re.compile(r"^(?:\(([A-D])\)|([A-D])(?:[.、。):：]?))$")
_DIGIT_ANSWER_RE = re.compile(r"^(?:\(([1-4])\)|([1-4])(?:[.、。):：]?))$")
_SHEET_ILLEGAL_RE = re.compile(r"[:\\/?*\[\]]")
_SHEET_EDGE_TRIM_RE = re.compile(r"^['\s\u3000]+|['\s\u3000]+$")
_FILENAME_ILLEGAL_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
# Illegal XML 1.0 characters (keep \x09, \x0A, \x0D)
_XML_ILLEGAL_RE = re.compile(r"[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x84\x86-\x9F\uFFFE\uFFFF]")

_POSITIONAL_OPTION_PATTERNS: Tuple[re.Pattern[str], ...] = (
    re.compile(
        r"(?:以上|上述|下列).{0,3}"
        r"(?:全对|都对|皆对|全错|都错|皆错|均正确|均错误|都不对|均不对|皆是|皆非|都是|都不是|全部正确|全部错误)"
    ),
    re.compile(r"(?:^|[\s，,；;])(?:均正确|均错误|全部正确|全部错误)(?:$|[\s。.!！])"),
    re.compile(r"(?:^|[^A-Za-z])[A-D]\s*(?:和|与|及|、|\+)\s*[A-D](?:[^A-Za-z]|$)", re.IGNORECASE),
    re.compile(r"^[A-D]\s*/\s*[A-D](?:\s*(?:都|均|正确|对|错|项).*)?$", re.IGNORECASE),
    re.compile(r"(?:仅|只有)\s*[A-D](?:项|正确|对|错)?(?:$|[\s。.,，；;])", re.IGNORECASE),
    re.compile(r"\b(?:all|none)\s+of\s+the\s+above\b", re.IGNORECASE),
    re.compile(r"\bboth\s+[a-d]\s+and\s+[a-d]\b", re.IGNORECASE),
    re.compile(r"\bonly\s+[a-d]\b", re.IGNORECASE),
)

_COL_WIDTHS: Tuple[float, ...] = (38.0, 20.0, 20.0, 20.0, 20.0, 10.0, 22.0, 18.0, 16.0, 10.0, 44.0)


def clean_edge(text: str) -> str:
    if text.startswith("\ufeff"):
        text = text[1:]
    return _EDGE_WS_RE.sub("", text)


def to_half_width(text: str) -> str:
    out: List[str] = []
    for ch in text:
        code = ord(ch)
        if code == 0x3000:
            out.append(" ")
        elif 0xFF01 <= code <= 0xFF5E:
            out.append(chr(code - 0xFEE0))
        else:
            out.append(ch)
    return "".join(out)


def normalize_header_key(raw: str) -> str:
    return _HEADER_STRIP_RE.sub("", to_half_width(clean_edge(raw)).lower())


def normalize_newlines(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n")


def sanitize_xml_text(text: str) -> str:
    cleaned = _XML_ILLEGAL_RE.sub("", normalize_newlines(text))
    return (
        cleaned.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
        .replace("'", "&apos;")
    )


def sanitize_sheet_name(name: str) -> str:
    """Aligned with sanitizeSheetName() in src/storage/bankParser.ts plus Excel leading/trailing quote safety."""
    no_ctrl = _XML_ILLEGAL_RE.sub("", name)
    cleaned = _SHEET_ILLEGAL_RE.sub("_", no_ctrl).strip()[:28]
    cleaned = _SHEET_EDGE_TRIM_RE.sub("", cleaned)
    return cleaned or "题库"


def sanitize_filename(name: str) -> str:
    cleaned = _FILENAME_ILLEGAL_RE.sub("_", clean_edge(name)).strip(" .")
    return cleaned[:80] or "quiz-clash-bank"


def parse_difficulty(raw: str) -> Optional[str]:
    """Aligned with parseDifficulty() in src/storage/bankParser.ts, normalized to 简单/中等/困难."""
    if not raw:
        return "中等"
    norm = to_half_width(raw).lower()
    if norm in ("简单", "easy", "1"):
        return "简单"
    if norm in ("中等", "普通", "normal", "medium", "2"):
        return "中等"
    if norm in ("困难", "难", "hard", "3"):
        return "困难"
    return None


def parse_answer(raw: str, options: Sequence[str]) -> Tuple[Optional[str], Optional[str], Optional[str]]:
    """
    Aligned with parseAnswer() in src/storage/bankParser.ts:
    Priority 1: A-D letter markers (full/half width + common wrappers)
    Priority 2: Exact option text match (avoids numeric answer mis-indexing)
    Priority 3: Fallback 1-4 positional index
    Returns: (normalized_letter, error_code, error_message)
    """
    trimmed = clean_edge(raw)
    half = clean_edge(to_half_width(trimmed))
    upper = half.upper()

    m_letter = _LETTER_ANSWER_RE.match(upper)
    if m_letter:
        token = m_letter.group(1) or m_letter.group(2)
        return token, None, None

    matches = [i for i in range(4) if options[i] == trimmed]
    if len(matches) == 1:
        return CHOICE_LABELS[matches[0]], None, None
    if len(matches) > 1:
        return None, "AMBIGUOUS_ANSWER", f"答案「{trimmed}」与多个选项文本重复，存在歧义"

    m_digit = _DIGIT_ANSWER_RE.match(upper)
    if m_digit:
        token = m_digit.group(1) or m_digit.group(2)
        idx = int(token) - 1
        return CHOICE_LABELS[idx], None, None

    return None, "INVALID_ANSWER", f"答案「{trimmed}」不在 A–D / 1–4 且未匹配任一选项"


def is_formula_text(value: str) -> bool:
    return clean_edge(value).startswith("=")


def has_positional_wording(option_text: str) -> bool:
    half = to_half_width(clean_edge(option_text))
    return any(pattern.search(half) for pattern in _POSITIONAL_OPTION_PATTERNS)


def col_letter(col_index_1based: int) -> str:
    result: List[str] = []
    n = col_index_1based
    while n > 0:
        n, rem = divmod(n - 1, 26)
        result.append(chr(ord("A") + rem))
    return "".join(reversed(result))


def validate_and_normalize(
    data: Any,
    override_name: Optional[str] = None,
    fallback_name: str = "quiz-clash-bank",
) -> Tuple[str, List[Dict[str, str]], List[str], List[str]]:
    """
    Validate raw JSON structure and normalize every row to the 11 standard columns.
    Returns: (bank_name, normalized_rows, errors, warnings)
    """
    errors: List[str] = []
    warnings: List[str] = []
    suggested_name: Optional[str] = None

    if isinstance(data, list):
        raw_list = data
    elif isinstance(data, dict) and isinstance(data.get("questions"), list):
        raw_list = data["questions"]
        raw_name = data.get("name")
        if isinstance(raw_name, str) and clean_edge(raw_name):
            suggested_name = clean_edge(raw_name)
    else:
        return (
            override_name or fallback_name,
            [],
            ["[HEADER] JSON 根节点必须为题目数组，或包含 questions 数组的对象"],
            [],
        )

    bank_name = clean_edge(override_name) if override_name and clean_edge(override_name) else (suggested_name or fallback_name)

    if len(raw_list) == 0:
        return bank_name, [], ["[HEADER] JSON 题目数组为空"], []

    if len(raw_list) > MAX_DATA_ROWS:
        return bank_name, [], [f"[FILE_LIMIT] 题目记录数 ({len(raw_list)}) 超过上限 ({MAX_DATA_ROWS})"], []

    if len(raw_list) < MIN_QUESTIONS:
        errors.append(
            f"[MIN_QUESTIONS] 题库至少需要 {MIN_QUESTIONS} 道题目（当前仅 {len(raw_list)} 道），无法满足游戏导入与发题最小要求"
        )

    normalized_rows: List[Dict[str, str]] = []
    seen_stems: Dict[str, int] = {}

    for idx, item in enumerate(raw_list, start=1):
        loc = f"第 {idx} 题"
        row_errors: List[str] = []

        if not isinstance(item, dict):
            errors.append(f"[TYPE] {loc}不是合法 JSON 对象")
            continue

        raw_values: Dict[str, str] = {}
        field_has_error: set[str] = set()
        has_options_array = False

        if "options" in item and item["options"] is not None:
            opts_val = item["options"]
            if not isinstance(opts_val, list):
                row_errors.append(f"[TYPE] {loc}「options」必须为包含 4 个选项的数组")
                field_has_error.update(("optionA", "optionB", "optionC", "optionD"))
            else:
                has_options_array = True
                opt_fields = ("optionA", "optionB", "optionC", "optionD")
                if len(opts_val) > 4:
                    row_errors.append(f"[TYPE] {loc}「options」数组长度 ({len(opts_val)}) 超过 4 个选项")
                for k in range(min(4, len(opts_val))):
                    opt_field = opt_fields[k]
                    raw_opt = opts_val[k]
                    if raw_opt is None:
                        continue
                    if isinstance(raw_opt, dict) and "f" in raw_opt:
                        row_errors.append(f"[FORMULA] {loc}「{FIELD_LABELS[opt_field]}」包含公式对象，请改为纯文本")
                        field_has_error.add(opt_field)
                    elif isinstance(raw_opt, str):
                        raw_values[opt_field] = raw_opt
                    elif isinstance(raw_opt, (int, float)) and not isinstance(raw_opt, bool) and math.isfinite(raw_opt):
                        raw_values[opt_field] = str(raw_opt)
                    else:
                        row_errors.append(f"[TYPE] {loc}「{FIELD_LABELS[opt_field]}」字段值类型需为文本")
                        field_has_error.add(opt_field)

        for key, raw_val in item.items():
            if key == "options":
                continue
            field = HEADER_ALIASES.get(normalize_header_key(str(key)))
            if not field:
                continue
            if raw_val is None:
                continue
            if isinstance(raw_val, dict) and "f" in raw_val:
                row_errors.append(f"[FORMULA] {loc}「{FIELD_LABELS[field]}」包含公式对象，请改为纯文本")
                field_has_error.add(field)
                continue
            if (
                field == "answer"
                and isinstance(raw_val, int)
                and not isinstance(raw_val, bool)
                and 0 <= raw_val <= 3
                and has_options_array
            ):
                raw_values["answer"] = CHOICE_LABELS[raw_val]
            elif isinstance(raw_val, str):
                raw_values[field] = raw_val
            elif isinstance(raw_val, (int, float)) and not isinstance(raw_val, bool) and math.isfinite(raw_val):
                raw_values[field] = str(raw_val)
            else:
                row_errors.append(f"[TYPE] {loc}「{FIELD_LABELS[field]}」字段值类型需为文本")
                field_has_error.add(field)

        cleaned_values: Dict[str, str] = {}
        for field in ALL_FIELDS:
            val = raw_values.get(field, "")
            cleaned = normalize_newlines(clean_edge(_XML_ILLEGAL_RE.sub("", val)))
            if cleaned and is_formula_text(cleaned):
                row_errors.append(
                    f"[FORMULA] {loc}「{FIELD_LABELS[field]}」以 \"=\" 开头，可能被识别为 Excel 公式，请改为纯文本"
                )
                field_has_error.add(field)
                cleaned_values[field] = ""
            else:
                cleaned_values[field] = cleaned

        for req_field in REQUIRED_FIELDS:
            if not cleaned_values.get(req_field) and req_field not in field_has_error:
                row_errors.append(f"[MISSING] {loc}缺少必填字段「{FIELD_LABELS[req_field]}」")

        diff_raw = cleaned_values.get("difficulty", "")
        normalized_diff = parse_difficulty(diff_raw)
        if normalized_diff is None:
            row_errors.append(
                f"[DIFFICULTY] {loc}难度「{diff_raw}」非法（仅支持 简单/中等/困难 或 easy/medium/normal/hard）"
            )
            normalized_diff = "中等"

        options = [
            cleaned_values["optionA"],
            cleaned_values["optionB"],
            cleaned_values["optionC"],
            cleaned_values["optionD"],
        ]
        all_options_filled = all(bool(opt) for opt in options)

        normalized_answer = ""
        if cleaned_values["answer"] and all_options_filled:
            ans_letter, ans_err_code, ans_err_msg = parse_answer(cleaned_values["answer"], options)
            if ans_err_code is not None or ans_letter is None:
                row_errors.append(f"[{ans_err_code}] {loc}{ans_err_msg}")
            else:
                normalized_answer = ans_letter

        if all_options_filled and len(set(options)) != 4:
            row_errors.append(f"[DUPLICATE_OPTION] {loc}存在重复选项文本，请确保 4 个选项互不相同")

        if row_errors:
            errors.extend(row_errors)
            continue

        # Soft warnings (checked on valid rows)
        stem = cleaned_values["question"]
        if stem in seen_stems:
            warnings.append(f"[DUPLICATE_STEM] {loc}与第 {seen_stems[stem]} 题题干重复：「{stem}」")
        else:
            seen_stems[stem] = idx

        if len(stem) > SOFT_MAX_STEM_LEN:
            warnings.append(
                f"[LONG_STEM] {loc}题干过长（{len(stem)} 字，建议 ≤ {SOFT_MAX_STEM_LEN} 字，优先 ≤ 24 字）"
            )

        for opt_idx, opt_text in enumerate(options):
            opt_label = FIELD_LABELS[f"option{CHOICE_LABELS[opt_idx]}"]
            if has_positional_wording(opt_text):
                warnings.append(
                    f"[POSITION_DEPENDENT_OPTION] {loc}「{opt_label}」含位置依赖表述「{opt_text}」（游戏会自动打乱选项顺序）"
                )
            if len(opt_text) > SOFT_MAX_OPTION_LEN:
                warnings.append(
                    f"[LONG_OPTION] {loc}「{opt_label}」过长（{len(opt_text)} 字，建议 ≤ {SOFT_MAX_OPTION_LEN} 字，中文优先 ≤ 14 字）"
                )

        normalized_rows.append(
            {
                "question": stem,
                "optionA": options[0],
                "optionB": options[1],
                "optionC": options[2],
                "optionD": options[3],
                "answer": normalized_answer,
                "speechText": cleaned_values["speechText"],
                "phonetic": cleaned_values["phonetic"],
                "tag": cleaned_values["tag"],
                "difficulty": normalized_diff,
                "explanation": cleaned_values["explanation"],
            }
        )

    # Answer distribution balance warning
    if len(normalized_rows) >= SOFT_IMBALANCE_MIN_QUESTIONS:
        ans_counts = Counter(r["answer"] for r in normalized_rows)
        total = len(normalized_rows)
        for letter in CHOICE_LABELS:
            ratio = ans_counts.get(letter, 0) / total
            if ratio > SOFT_IMBALANCE_RATIO:
                warnings.append(
                    f"[ANSWER_IMBALANCE] 答案分布严重失衡：选项 {letter} 占比 {ratio:.1%}（{ans_counts[letter]}/{total}，建议单字母 ≤ 55%）"
                )

    return bank_name, normalized_rows, errors, warnings


def build_xlsx_bytes(rows: Sequence[Dict[str, str]], sheet_name: str) -> bytes:
    """
    Generate a minimal, standards-compliant OOXML .xlsx workbook using only
    Python standard library (zipfile + XML). Every cell is forced to inlineStr
    text type with '@' text number format to prevent Excel date/number coercion.
    """
    safe_sheet = sanitize_sheet_name(sheet_name)
    sheet_attr = sanitize_xml_text(safe_sheet)

    total_rows = 1 + len(rows)
    total_cols = len(TEMPLATE_HEADERS)
    dimension_ref = f"A1:{col_letter(total_cols)}{total_rows}"

    content_types_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/styles.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        "</Types>"
    )

    root_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="xl/workbook.xml"/>'
        "</Relationships>"
    )

    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        "<sheets>"
        f'<sheet name="{sheet_attr}" sheetId="1" r:id="rId1"/>'
        "</sheets>"
        "</workbook>"
    )

    workbook_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
        'Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
        'Target="styles.xml"/>'
        "</Relationships>"
    )

    # numFmtId="49" is Excel's built-in '@' (Text) format.
    # Style 0: body text cell; Style 1: bold header text cell with subtle fill.
    styles_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<fonts count="2">'
        '<font><sz val="11"/><name val="Arial"/></font>'
        '<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Arial"/></font>'
        "</fonts>"
        '<fills count="3">'
        '<fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>'
        "</fills>"
        '<borders count="1">'
        "<border><left/><right/><top/><bottom/><diagonal/></border>"
        "</borders>"
        '<cellStyleXfs count="1">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>'
        "</cellStyleXfs>"
        '<cellXfs count="2">'
        '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1">'
        '<alignment vertical="center" wrapText="1"/>'
        "</xf>"
        '<xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" '
        'applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1">'
        '<alignment horizontal="center" vertical="center" wrapText="1"/>'
        "</xf>"
        "</cellXfs>"
        '<cellStyles count="1">'
        '<cellStyle name="Normal" xfId="0" builtinId="0"/>'
        "</cellStyles>"
        "</styleSheet>"
    )

    cols_xml_parts = [
        f'<col min="{i}" max="{i}" width="{w:.1f}" customWidth="1"/>'
        for i, w in enumerate(_COL_WIDTHS, start=1)
    ]

    row_xml_parts: List[str] = []

    def make_row_xml(row_num: int, values: Sequence[str], style_idx: int) -> str:
        cells: List[str] = []
        for col_idx, val in enumerate(values, start=1):
            ref = f"{col_letter(col_idx)}{row_num}"
            escaped = sanitize_xml_text(val)
            cells.append(
                f'<c r="{ref}" s="{style_idx}" t="inlineStr">'
                f'<is><t xml:space="preserve">{escaped}</t></is>'
                "</c>"
            )
        return f'<row r="{row_num}">{"".join(cells)}</row>'

    row_xml_parts.append(make_row_xml(1, TEMPLATE_HEADERS, style_idx=1))
    for row_num, row_dict in enumerate(rows, start=2):
        row_vals = [row_dict[field] for field in ALL_FIELDS]
        row_xml_parts.append(make_row_xml(row_num, row_vals, style_idx=0))

    sheet1_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<dimension ref="{dimension_ref}"/>'
        "<sheetViews>"
        '<sheetView tabSelected="1" workbookViewId="0">'
        '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
        "</sheetView>"
        "</sheetViews>"
        '<sheetFormatPr defaultRowHeight="20"/>'
        f'<cols>{"".join(cols_xml_parts)}</cols>'
        f'<sheetData>{"".join(row_xml_parts)}</sheetData>'
        "</worksheet>"
    )

    buf = io.BytesIO()
    fixed_dt = (2026, 1, 1, 0, 0, 0)
    entries = (
        ("[Content_Types].xml", content_types_xml),
        ("_rels/.rels", root_rels_xml),
        ("xl/workbook.xml", workbook_xml),
        ("xl/_rels/workbook.xml.rels", workbook_rels_xml),
        ("xl/styles.xml", styles_xml),
        ("xl/worksheets/sheet1.xml", sheet1_xml),
    )
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for arcname, content in entries:
            info = zipfile.ZipInfo(arcname, date_time=fixed_dt)
            info.create_system = 3
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, content.encode("utf-8"))
    return buf.getvalue()


def build_csv_bytes(rows: Sequence[Dict[str, str]]) -> bytes:
    """Generate UTF-8 with BOM + CRLF + RFC 4180 CSV bytes."""
    sio = io.StringIO(newline="")
    writer = csv.writer(
        sio,
        delimiter=",",
        quotechar='"',
        quoting=csv.QUOTE_MINIMAL,
        doublequote=True,
        lineterminator="\r\n",
    )
    writer.writerow(TEMPLATE_HEADERS)
    for row_dict in rows:
        writer.writerow([normalize_newlines(row_dict[field]) for field in ALL_FIELDS])
    return ("\ufeff" + sio.getvalue()).encode("utf-8")


def configure_utf8_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfig = getattr(stream, "reconfigure", None)
        if callable(reconfig):
            try:
                reconfig(encoding="utf-8", errors="replace")
            except (AttributeError, OSError, ValueError):
                pass


def load_json_input(input_arg: str) -> Tuple[Any, str]:
    if input_arg == "-":
        stdin_buf = getattr(sys.stdin, "buffer", None)
        if stdin_buf is not None:
            try:
                raw_text = stdin_buf.read().decode("utf-8-sig")
            except UnicodeDecodeError as exc:
                raise ValueError("标准输入不是有效的 UTF-8 编码") from exc
        else:
            raw_text = sys.stdin.read()
        fallback_name = "quiz-clash-bank"
    else:
        path = Path(input_arg)
        if not path.is_file():
            raise FileNotFoundError(f"找不到输入文件：{input_arg}")
        raw_text = path.read_text(encoding="utf-8-sig")
        fallback_name = path.stem or "quiz-clash-bank"
    if raw_text.startswith("\ufeff"):
        raw_text = raw_text[1:]
    try:
        data = json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise ValueError(f"JSON 语法错误（第 {exc.lineno} 行第 {exc.colno} 列）：{exc.msg}") from exc
    return data, fallback_name


def format_summary(
    bank_name: str,
    rows: Sequence[Dict[str, str]],
    warnings: Sequence[str],
    written_files: Sequence[Path],
    validate_only: bool,
) -> str:
    total = len(rows)
    diff_counter = Counter(r["difficulty"] for r in rows)
    ans_counter = Counter(r["answer"] for r in rows)
    speech_count = sum(1 for r in rows if r["speechText"])
    phonetic_count = sum(1 for r in rows if r["phonetic"])

    lines: List[str] = [
        f"题库校验通过：{bank_name}",
        f"总题数：{total} 题",
        "难度分布："
        + " / ".join(
            f"{label} {diff_counter.get(label, 0)} ({(diff_counter.get(label, 0) / total * 100) if total else 0:.0f}%)"
            for label in DIFFICULTY_LABELS
        ),
        "答案分布："
        + " / ".join(
            f"{letter} {ans_counter.get(letter, 0)} ({(ans_counter.get(letter, 0) / total * 100) if total else 0:.0f}%)"
            for letter in CHOICE_LABELS
        ),
        f"外语字段：朗读文本 {speech_count} 题 · 音标 {phonetic_count} 题",
    ]

    if warnings:
        lines.append(f"软告警（{len(warnings)} 条）：")
        for w in warnings:
            lines.append(f"  - {w}")
    else:
        lines.append("软告警：0 条")

    if validate_only:
        lines.append("模式：仅校验（--validate-only），未写入输出文件。")
    else:
        lines.append("已生成文件：")
        for fp in written_files:
            size = fp.stat().st_size
            lines.append(f"  - {fp} ({size:,} bytes)")
        lines.append("导入指引：打开《智刃对决 · QUIZ CLASH》→ 题库管理中心 → 上传生成的 .csv（或 .xlsx）文件 → 确认预览 0 报错后保存入库。")

    return "\n".join(lines)


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="build_bank.py",
        description="校验结构化题目 JSON 并生成 100% 符合《智刃对决 · QUIZ CLASH》导入规范的题库文件（默认输出单个 UTF-8 BOM .csv，按需支持 --format xlsx|both；纯 Python 3 标准库零依赖）。",
    )
    parser.add_argument(
        "--input",
        required=True,
        help="输入 JSON 文件路径，或传入 '-' 从标准输入读取",
    )
    parser.add_argument(
        "--out-dir",
        default=".",
        help="输出目录路径（默认当前目录）",
    )
    parser.add_argument(
        "--name",
        default=None,
        help="题库名称（覆盖 JSON 内 name 字段；同时用于输出文件名与工作表名）",
    )
    parser.add_argument(
        "--format",
        choices=("xlsx", "csv", "both"),
        default="csv",
        help="输出格式：csv | xlsx | both（默认 csv，仅输出单个 UTF-8 BOM .csv 文件；需要 Excel 时可显式传 --format xlsx 或 --format both）",
    )
    parser.add_argument(
        "--validate-only",
        action="store_true",
        help="仅执行校验与统计输出，不写入文件",
    )
    parser.add_argument(
        "--strict",
        action="store_true",
        help="严格模式：将所有软告警（重复题干、位置依赖选项、超长文案、答案分布失衡）视为失败并返回非零退出码",
    )
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    configure_utf8_stdio()
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    try:
        data, fallback_name = load_json_input(args.input)
    except (FileNotFoundError, ValueError, OSError) as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return 1

    bank_name, rows, errors, warnings = validate_and_normalize(
        data,
        override_name=args.name,
        fallback_name=fallback_name,
    )

    if errors:
        print(f"校验失败：共发现 {len(errors)} 处错误（有效题 {len(rows)} 道）", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        if warnings:
            print(f"同时存在 {len(warnings)} 条软告警：", file=sys.stderr)
            for warn in warnings:
                print(f"  - {warn}", file=sys.stderr)
        return 1

    if args.strict and warnings:
        print(f"严格模式（--strict）校验失败：共发现 {len(warnings)} 条软告警", file=sys.stderr)
        for warn in warnings:
            print(f"  - {warn}", file=sys.stderr)
        return 1

    written_files: List[Path] = []
    if not args.validate_only:
        out_dir = Path(args.out_dir)
        out_dir.mkdir(parents=True, exist_ok=True)
        safe_file_stem = sanitize_filename(bank_name)

        if args.format in ("xlsx", "both"):
            xlsx_path = out_dir / f"{safe_file_stem}.xlsx"
            xlsx_path.write_bytes(build_xlsx_bytes(rows, sheet_name=bank_name))
            written_files.append(xlsx_path)

        if args.format in ("csv", "both"):
            csv_path = out_dir / f"{safe_file_stem}.csv"
            csv_path.write_bytes(build_csv_bytes(rows))
            written_files.append(csv_path)

    print(format_summary(bank_name, rows, warnings, written_files, args.validate_only))
    return 0


if __name__ == "__main__":
    sys.exit(main())
