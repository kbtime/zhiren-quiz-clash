// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0

/**
 * Single source of truth for the AI bank-builder Skill links and install prompt.
 *
 * The bank manager, the homepage user guide and the public docs all read these
 * constants so the published install instructions can never drift apart.
 */
export const SKILL_INSTALL_DOC_URL = 'https://zhiren.17m.top/skills/INSTALL.md'
export const SKILL_ZIP_URL = 'https://zhiren.17m.top/skills/quiz-clash-bank-builder.zip'
export const SKILL_PAGE_URL = 'https://zhiren.17m.top/skills/'
export const SKILL_INSTALL_PROMPT =
  '请阅读 https://zhiren.17m.top/skills/INSTALL.md 的安装说明，帮我自动下载并安装《智刃对决》题库制作技能（quiz-clash-bank-builder），完成后跑一遍自检并告诉我怎么发资料给你出题。'
