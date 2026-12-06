// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import wechatQrUrl from '../assets/wechat-qr.jpg'
import {
  APP_AUTHOR,
  APP_AUTHOR_DISPLAY,
  APP_LICENSE_LABEL,
  OSS_DOWNLOAD_CENTER_URL,
  OSS_OFFLINE_DOWNLOAD_URL,
  OSS_ONLINE_URL,
  OSS_REPO_URL,
  OSS_SKILL_DIR_URL,
  OSS_SOURCE_ZIP_URL,
  WECHAT_OFFICIAL_ACCOUNT,
} from '../config/ossInfo'
import { SKILL_INSTALL_DOC_URL, SKILL_INSTALL_PROMPT, SKILL_PAGE_URL } from '../config/skillInfo'
import { AI_CHARACTER_PROFILES, AI_PRESETS } from '../config/tuning'
import { BUILTIN_BANK_COUNT, BUILTIN_QUESTION_TOTAL } from '../data/builtinBankMeta'
import { CHARACTERS } from '../data/characters'
import type { AiDifficulty } from '../config/tuning'
import type { CharacterId } from '../engine/battleTypes'
import { ArcadeIcon } from './ui/ArcadeIcon'
import type { ArcadeIconName } from './ui/ArcadeIcon'

export interface UserGuideModalProps {
  open: boolean
  onClose: () => void
}

interface GuideSectionDef {
  readonly id: string
  readonly num: string
  readonly navLabel: string
  readonly icon: ArcadeIconName
  readonly title: string
  readonly desc: string
}

const GUIDE_SECTIONS: readonly GuideSectionDef[] = [
  {
    id: 'quickstart',
    num: '01',
    navLabel: '快速上手（在线 / 离线）',
    icon: 'bolt',
    title: '01. 快速上手：两种运行方式与 3 步开战',
    desc: '无需注册账号、无需安装客户端，联网或完全断网均可 10 秒进入课堂 / 亲子对决。',
  },
  {
    id: 'home',
    num: '02',
    navLabel: '首页功能与顶栏控制',
    icon: 'home',
    title: '02. 首页功能总览与顶栏控制',
    desc: '首页融合 6 位角色动态展示舞台、顶部快捷控制栏与底部三大核心入口，以及本次新增的「使用指南」直达入口。',
  },
  {
    id: 'lobby',
    num: '03',
    navLabel: '备战大厅：选角与规则',
    icon: 'shield',
    title: '03. 备战大厅：选角、跨级题库与赛制规则',
    desc: '进入 PVP 或 PVE 备战大厅后，自动播放专属电音放克选角 BGM；左上角大号「返回首页」一键回退。',
  },
  {
    id: 'battle',
    num: '04',
    navLabel: '对战机制与双端操作',
    icon: 'pvp-swords',
    title: '04. 对战机制、双端操作与赛后复盘',
    desc: '所有题目随机洗牌发牌，答对出招、答错受罚、满能必杀，兼顾键盘极速连击与大屏多点触控。',
  },
  {
    id: 'pve-ai',
    num: '05',
    navLabel: 'PVE 拟人 AI 深度详解',
    icon: 'pve-bot',
    title: '05. PVE 拟人博弈 AI 深度详解（v1.13.0）',
    desc: 'AI 严格公平不偷看玩家实时按键，具备题目阅读感知、战局心态切换、破盾必杀战术与有界节奏响应。',
  },
  {
    id: 'banks',
    num: '06',
    navLabel: '题库管理、编辑与备份',
    icon: 'bank-books',
    title: '06. 题库管理中心全攻略（导入、编辑与备份迁移）',
    desc: `内置 ${BUILTIN_BANK_COUNT} 套 ${BUILTIN_QUESTION_TOTAL} 题演示题库，同时支持无限导入自有学科题库、分类整理与跨设备一键迁移。`,
  },
  {
    id: 'ai-skill',
    num: '07',
    navLabel: 'AI 一键出题 Skill 指南',
    icon: 'sparkle',
    title: '07. AI 一键出题指南（quiz-clash-bank-builder Skill）',
    desc: '不需要手动敲表格！把课本笔记、Word、PDF、PPT 或单词表丢给你的 AI 助手，30 秒生成 100% 过检题库。',
  },
  {
    id: 'faq',
    num: '08',
    navLabel: '常见问题与开源协议',
    icon: 'bulb',
    title: '08. 常见问题（FAQ）、官方入口与开源协议',
    desc: '排查教室大屏高频问题，查看国内高速下载通道与 CC BY-NC-SA 4.0 版权边界。',
  },
]

const GUIDE_FIGHTER_IDS: readonly CharacterId[] = [
  'astra',
  'gale',
  'ignis',
  'aegis',
  'zero-x',
  'spark',
]

const RULE_ROWS: ReadonlyArray<readonly [string, string, string, string]> = [
  ['赛制模式', 'BO1（一局胜负） / BO3（三局两胜）', 'BO1', '课堂快节奏轮换用 BO1；亲子深度决战用 BO3'],
  ['初始血量', '600 / 800 / 1000 / 1500 HP', '1000 HP', '想 1 分钟速决选 600；想多刷几轮题选 1500'],
  ['单局时长', '60s / 90s / 120s / 不限时', '90s', '课堂计时赛选 60–90s；低年级练题选不限时'],
  ['单题限时', '关闭 / 15s / 20s', '关闭', '开启后超时自动判跳过并断连击，防止卡题拖延'],
  ['答错回血', '关闭(0) / +50 / +65 / +80 / +100 HP', '+65 HP', '一方答错时对手回血，强化“求稳不乱蒙”的策略'],
  ['AI 难度（仅 PVE）', '新手 / 进阶 / 宗师', '进阶', '随时在右侧 AI 卡片顶部 3 档胶囊一键切换'],
]

const DIFFICULTY_ROWS: ReadonlyArray<readonly [AiDifficulty, string, string, string]> = [
  [
    'easy',
    '友好陪练，适合低年级热身与陌生题库',
    '约 4.5–6.5s',
    '直接预警 1.4–2.2s（给足玩家开盾 / 反制时间），连对过多会自动轻微疲劳',
  ],
  [
    'normal',
    '默认推荐，根据你的速度温和弹性拉扯',
    '约 2.6–4.2s',
    '常规预警 0.75–1.3s；懂斩杀与残血泄大，手头快答完时会顺手等破盾（上限 1.8s）',
  ],
  [
    'hard',
    '高压竞技，面对键盘高手也能打得难解难分',
    '约 1.8–2.8s',
    '会蓄力先破你的盾再交必杀（上限 3.2s），预警严格不低于 450ms，绝不无预警偷袭',
  ],
]

const CSV_SAMPLE = `题目,选项A,选项B,选项C,选项D,答案,难度,标签,解析,朗读文本,音标
"床前明月光，下一句是？","疑是地上霜","低头思故乡","举头望明月","处处闻啼鸟",A,easy,唐诗,"李白《静夜思》首联：床前明月光，疑是地上霜。",,
"3/4 + 1/4 等于多少？","1","1/2","3/8","2",A,normal,分数,"同分母分数相加，分子相加分母不变，4/4 = 1。",,
"apple 的中文意思是？","香蕉","苹果","橙子","葡萄",B,easy,词汇,"apple 意为苹果。",apple,"/ˈæp.əl/"`

const XLSX_SAMPLE = '题目\t选项A\t选项B\t选项C\t选项D\t答案\t难度\t标签\t解析\t朗读文本\t音标'

const JSON_SAMPLE = `{
  "name": "四年级科学随堂测",
  "questions": [
    {
      "stem": "水的沸点在标准大气压下是多少摄氏度？",
      "options": ["50℃", "80℃", "100℃", "120℃"],
      "answer": "C",
      "difficulty": "easy",
      "tag": "物理常识",
      "explanation": "标准大气压下纯水的沸点为 100℃。"
    }
  ]
}`

export const GUIDE_TEMPLATE_TABS = [
  { id: 'csv', label: 'CSV 模板（最推荐）', sample: CSV_SAMPLE, copyLabel: '复制示例' },
  { id: 'xlsx', label: 'Excel (.xlsx) 模板', sample: XLSX_SAMPLE, copyLabel: '复制列名模板' },
  { id: 'json', label: 'JSON 格式', sample: JSON_SAMPLE, copyLabel: '复制示例' },
] as const

export type GuideTemplateTabId = (typeof GUIDE_TEMPLATE_TABS)[number]['id']

/**
 * Copies text through the async Clipboard API and falls back to the legacy
 * `execCommand('copy')` path for `file://` offline builds and older WebViews.
 */
export async function copyGuideText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the textarea fallback below.
  }
  if (typeof document === 'undefined') return false
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.top = '-9999px'
  textarea.style.left = '-9999px'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  try {
    textarea.focus()
    textarea.select()
    textarea.setSelectionRange(0, text.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    textarea.remove()
  }
}

function aiStyleLabel(id: CharacterId): string {
  const profile = AI_CHARACTER_PROFILES[id]
  if (profile.ultFactor < 0.93) return '必杀果断'
  if (profile.speedFactor < 1) return '快攻连击'
  if (profile.accuracyDelta > 0) return '沉稳高命中'
  return '均衡博弈'
}

function difficultyTitle(difficulty: AiDifficulty): string {
  return AI_PRESETS[difficulty].label
}

function difficultyAccuracy(difficulty: AiDifficulty): string {
  return `~${Math.round(AI_PRESETS[difficulty].accuracy * 100)}%`
}

export function UserGuideModal({ open, onClose }: UserGuideModalProps) {
  // v1.14.1: the guide opens scrolled to the top so the copyright / WeChat
  // spotlight card is the very first thing visitors see.
  const [activeSection, setActiveSection] = useState<string>('author')
  const [templateTab, setTemplateTab] = useState<GuideTemplateTabId>('csv')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({})
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [open, onClose])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
    }
  }, [])

  if (!open) return null

  const handleJump = (id: string) => {
    setActiveSection(id)
    const container = bodyRef.current
    const target = sectionRefs.current[id]
    if (!container || !target) return
    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ top: Math.max(0, target.offsetTop - 8), behavior: 'smooth' })
    } else {
      container.scrollTop = Math.max(0, target.offsetTop - 8)
    }
  }

  const handleJumpSpotlight = () => {
    setActiveSection('author')
    const container = bodyRef.current
    if (!container) return
    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ top: 0, behavior: 'smooth' })
    } else {
      container.scrollTop = 0
    }
  }

  const handleBodyScroll = () => {
    const container = bodyRef.current
    if (!container) return
    // The spotlight sits above the hero; treat the first ~120px as "00 版权与公众号".
    if (container.scrollTop < 120) {
      setActiveSection('author')
      return
    }
    const threshold = container.scrollTop + 96
    let current = GUIDE_SECTIONS[0]!.id
    for (const section of GUIDE_SECTIONS) {
      const element = sectionRefs.current[section.id]
      if (element && element.offsetTop <= threshold) current = section.id
    }
    setActiveSection(current)
  }

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyGuideText(text)
    if (!ok) return
    setCopiedKey(key)
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null
      setCopiedKey(null)
    }, 1600)
  }

  const activeTab = GUIDE_TEMPLATE_TABS.find((tab) => tab.id === templateTab) ?? GUIDE_TEMPLATE_TABS[0]

  return (
    <div className="guide-modal-layer" role="presentation" onClick={onClose}>
      <section
        className="guide-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="guide-modal-head">
          <button
            type="button"
            className="guide-back-btn"
            aria-label="返回上一页"
            onClick={onClose}
            autoFocus
          >
            <ArcadeIcon name="arrow-left" size={18} />
            <span>返回</span>
          </button>
          <div className="guide-modal-title-wrap">
            <span className="guide-modal-eyebrow">
              <ArcadeIcon name="book-open" size={15} />
              <span>系统完整操作手册 · 在线版 &amp; 离线解压版</span>
            </span>
            <h2 id="guide-modal-title" className="guide-modal-title">
              《智刃对决 · QUIZ CLASH》系统使用指南（v{__APP_VERSION__}）
            </h2>
          </div>
          <button
            type="button"
            className="guide-close-btn modal-close-pill"
            aria-label="关闭使用指南"
            onClick={onClose}
          >
            <ArcadeIcon name="close" size={16} />
            <span>关闭</span>
          </button>
        </header>

        <div className="guide-modal-body">
          <aside className="guide-toc" aria-label="使用指南目录">
            <div className="guide-toc-brand">
              <span className="guide-toc-mark" aria-hidden="true">
                <ArcadeIcon name="book-open" size={22} />
              </span>
              <div>
                <strong>使用指南</strong>
                <span>QUIZ CLASH · v{__APP_VERSION__}</span>
              </div>
            </div>

            <p className="guide-toc-title">目录导航</p>
            <ul className="guide-toc-list">
              <li>
                <button
                  type="button"
                  className="guide-toc-link"
                  data-guide-spotlight="true"
                  data-active={activeSection === 'author' ? 'true' : 'false'}
                  aria-current={activeSection === 'author' ? 'true' : undefined}
                  onClick={handleJumpSpotlight}
                >
                  <span className="guide-toc-num">00</span>
                  <span>版权与公众号</span>
                </button>
              </li>
              {GUIDE_SECTIONS.map((section) => (
                <li key={section.id}>
                  <button
                    type="button"
                    className="guide-toc-link"
                    data-guide-target={section.id}
                    data-active={activeSection === section.id ? 'true' : 'false'}
                    aria-current={activeSection === section.id ? 'true' : undefined}
                    onClick={() => handleJump(section.id)}
                  >
                    <span className="guide-toc-num">{section.num}</span>
                    <span>{section.navLabel}</span>
                  </button>
                </li>
              ))}
            </ul>

            <div className="guide-toc-links">
              <a className="guide-toc-link-btn guide-toc-link-red" href={OSS_ONLINE_URL} target="_blank" rel="noopener noreferrer">
                打开在线版
                <ArcadeIcon name="external-link" size={13} />
              </a>
              <a className="guide-toc-link-btn" href={OSS_DOWNLOAD_CENTER_URL} target="_blank" rel="noopener noreferrer">
                国内高速下载中心
                <ArcadeIcon name="external-link" size={13} />
              </a>
              <a className="guide-toc-link-btn" href={OSS_REPO_URL} target="_blank" rel="noopener noreferrer">
                GitHub 开源仓库
                <ArcadeIcon name="external-link" size={13} />
              </a>
            </div>
          </aside>

          <div className="guide-body" ref={bodyRef} onScroll={handleBodyScroll}>
            <aside className="guide-author-spotlight" data-guide-author="true" aria-label="版权声明与微信公众号">
              <div className="guide-author-main">
                <div className="guide-author-badges">
                  <span className="guide-author-badge guide-author-badge-gold">原创独立开发</span>
                  <span className="guide-author-badge">Copyright &copy; 2026 廖宏 (lhong)</span>
                  <span className="guide-author-badge guide-author-badge-license">{APP_LICENSE_LABEL}</span>
                </div>
                <h2 className="guide-author-title">
                  本系统由 <strong>{APP_AUTHOR_DISPLAY}</strong> 独立设计并开发完成
                </h2>
                <p className="guide-author-desc">
                  《智刃对决 · QUIZ CLASH》全部源码、交互设计与配套工具均由 <strong>{APP_AUTHOR_DISPLAY}</strong> 独立研发维护，保留全部版权。本项目按 <strong>{APP_LICENSE_LABEL}</strong> 协议开源共享——<strong>个人学习、家庭亲子与学校课堂免费教学可放心使用</strong>，衍生修改须同等开源并保留原作者署名，禁止任何未经书面授权的商业使用。
                </p>
                <p className="guide-author-desc">
                  有更多学科题库定制需求、版本更新获取、AI 教育工具交流，或洽谈商业授权与合作，欢迎微信扫码关注右侧公众号 <strong>【{WECHAT_OFFICIAL_ACCOUNT}】</strong> 联系作者。
                </p>
              </div>
              <figure className="guide-author-qr">
                <span className="guide-author-qr-frame">
                  <img
                    src={wechatQrUrl}
                    alt={`微信公众号：${WECHAT_OFFICIAL_ACCOUNT}`}
                    width={136}
                    height={136}
                    decoding="async"
                  />
                </span>
                <figcaption>
                  <strong>公众号：{WECHAT_OFFICIAL_ACCOUNT}</strong>
                  <span>微信扫码关注 · 获取更新与更多服务</span>
                </figcaption>
              </figure>
            </aside>

            <header className="guide-hero">
              <span className="guide-hero-eyebrow">
                <ArcadeIcon name="bolt" size={14} />
                <span>系统完整操作手册 · 适用 v{__APP_VERSION__} 在线版 &amp; 离线解压版</span>
              </span>
              <h1>
                《智刃对决 <span>· QUIZ CLASH</span>》使用指南
              </h1>
              <p className="guide-hero-desc">
                一款<strong>纯前端、零后端、断网即玩</strong>的全学科跨级答题格斗网页游戏。专为教室希沃触控大屏、家庭亲子同屏 PK 与电脑单机闯关设计：支持左右独立题库、手动伤害平衡、6 位专属斗士、拟人博弈 AI 与自定义 Excel / CSV / JSON 题库导入。
              </p>
              <div className="guide-hero-pills">
                <span className="guide-pill">在线直达：<strong>zhiren.17m.top</strong></span>
                <span className="guide-pill">浏览器兼容：<strong>Chrome 80+ / Safari 14+</strong></span>
                <span className="guide-pill">协议：<strong>{APP_LICENSE_LABEL}（课堂免费）</strong></span>
              </div>
            </header>

            {/* 01 Quick start */}
            <section
              className="guide-section"
              id="quickstart"
              data-guide-section="quickstart"
              ref={(element) => { sectionRefs.current.quickstart = element }}
            >
              <SectionHead section={GUIDE_SECTIONS[0]!} />
              <div className="guide-grid-2">
                <article className="guide-card guide-card-red">
                  <h4>方式一：在线直接打开 <span className="guide-tag guide-tag-red">最省事</span></h4>
                  <p>
                    用电脑、平板或教室触控电视浏览器打开{' '}
                    <a href={OSS_ONLINE_URL} target="_blank" rel="noopener noreferrer"><strong>zhiren.17m.top</strong></a>{' '}
                    即可开玩，永远自动使用最新版本，且所有自定义题库均存在本地浏览器内、不上传云端。
                  </p>
                </article>
                <article className="guide-card guide-card-gold">
                  <h4>方式二：下载离线解压即用包 <span className="guide-tag guide-tag-gold">教室断网首选</span></h4>
                  <p>
                    前往国内高速下载中心{' '}
                    <a href={OSS_DOWNLOAD_CENTER_URL} target="_blank" rel="noopener noreferrer"><strong>zhiren.17m.top/downloads/</strong></a>{' '}
                    下载 <code>quiz-clash-offline-latest.zip</code>，解压后直接双击 <strong><code>智刃对决-直接双击打开.html</code></strong>（全资源单文件内联，0 外网请求，兼容老旧希沃大屏 Chrome 80+）。
                  </p>
                  <p className="guide-muted">
                    压缩包顶层另附 <strong><code>使用指南.html</code></strong>，可双击查看图文版完整手册；也可在游戏首页右上角点击「使用指南」随时打开。
                  </p>
                </article>
              </div>

              <div className="guide-steps">
                <article className="guide-step">
                  <span className="guide-step-num">STEP 1</span>
                  <strong>选择对战模式</strong>
                  <p>首页点击<strong>双人同屏 PK</strong>（师生 / 同学 / 亲子面对面）或<strong>单机街机对战</strong>（挑战 3 档拟人 AI）。</p>
                </article>
                <article className="guide-step">
                  <span className="guide-step-num">STEP 2</span>
                  <strong>选斗士、配题库与倍率</strong>
                  <p>左右两边可分别选不同年级 / 学科题库，并用 0.5x–2.0x 伤害倍率拉平实力差距，再按需调规则。</p>
                </article>
                <article className="guide-step">
                  <span className="guide-step-num">STEP 3</span>
                  <strong>答对连击 + 必杀决胜</strong>
                  <p>用键盘或触屏抢答：答对出招充能，满 4 格能量主动引爆必杀，赛后一键查看错题复盘。</p>
                </article>
              </div>

              <div className="guide-callout guide-callout-tip">
                <strong>教室希沃触控大屏最佳实践：</strong>打开页面后按 <code>F11</code> 或点击首页右上角<strong>「大屏全屏 F11」</strong>进入全屏；若教室电脑配置较老，点击顶栏<strong>「标准画质」</strong>切为<strong>「流畅省电」</strong>即可大幅降低 GPU 负担，保证 60 FPS 丝滑触控。
              </div>
            </section>

            {/* 02 Home */}
            <section
              className="guide-section"
              id="home"
              data-guide-section="home"
              ref={(element) => { sectionRefs.current.home = element }}
            >
              <SectionHead section={GUIDE_SECTIONS[1]!} />
              <div className="guide-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>区域 / 按钮</th>
                      <th>作用说明</th>
                      <th>实用小技巧</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><strong>使用指南</strong>（顶栏 / 底栏）</td>
                      <td>随时打开本手册，8 大模块图文速查，在线版与 <code>file://</code> 离线版均可使用</td>
                      <td>按 <code>Esc</code>、点击遮罩或底栏「关闭指南」都能退出</td>
                    </tr>
                    <tr>
                      <td><strong>开源 &amp; 离线版</strong>（顶栏）</td>
                      <td>弹出授权与下载卡片，提供国内高速离线包、源代码包、GitHub 仓库与 AI 制题 Skill 直达链接</td>
                      <td>离线双击打开时会自动显示“当前正在本地离线模式运行”提示条</td>
                    </tr>
                    <tr>
                      <td><strong>标准画质 / 流畅省电</strong></td>
                      <td>一键切换渲染特效档位，设置自动保存在本地浏览器</td>
                      <td>低端平板或老旧教室大屏建议切为<strong>流畅省电</strong>，自动降帧耗与粒子特效</td>
                    </tr>
                    <tr>
                      <td><strong>音效开 / 音效关</strong></td>
                      <td>全局静音开关，同时控制背景音乐、打击音效、播报语音与英文朗读</td>
                      <td>因浏览器安全策略，首次点击页面任意按钮会自动解锁街机分层音效</td>
                    </tr>
                    <tr>
                      <td><strong>大屏全屏 F11</strong></td>
                      <td>一键进入 / 退出浏览器全屏模式</td>
                      <td>强烈建议在触控电视上开启，防止学生误点到浏览器地址栏</td>
                    </tr>
                    <tr>
                      <td><strong>6 位角色展示舞台</strong></td>
                      <td>鼠标悬停（电脑端）切换出招姿态；直接点击角色预览专属必杀姿态与必杀音效</td>
                      <td>触控屏已做防悬停粘连处理，点完自动回位</td>
                    </tr>
                    <tr>
                      <td><strong>底部三大入口</strong></td>
                      <td><strong>双人同屏 PK</strong>（PVP）、<strong>单机街机对战</strong>（PVE）、<strong>题库管理中心</strong></td>
                      <td>题库管理中心角标会实时显示当前可用题库套数与总题量</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="guide-muted">
                6 位斗士舞台与底部 3 张模式卡是首页主视觉：本次仅新增顶栏醒目「使用指南」按钮与底栏快捷入口，绝不挤压舞台与模式卡；1280×720 与 1920×1080 均保持单行不换行。
              </p>
            </section>

            {/* 03 Lobby */}
            <section
              className="guide-section"
              id="lobby"
              data-guide-section="lobby"
              ref={(element) => { sectionRefs.current.lobby = element }}
            >
              <SectionHead section={GUIDE_SECTIONS[2]!} />
              <h3>6 位首发斗士图鉴（含 PVE AI 个性流派）</h3>
              <div className="guide-fighter-grid">
                {GUIDE_FIGHTER_IDS.map((id) => {
                  const fighter = CHARACTERS[id]
                  return (
                    <article
                      key={id}
                      className="guide-fighter"
                      data-guide-fighter={id}
                      style={{ '--guide-fc': fighter.color } as CSSProperties}
                    >
                      <div className="guide-fighter-head">
                        <span className="guide-fighter-name">{fighter.name}</span>
                        <span className="guide-fighter-title">{fighter.title}</span>
                      </div>
                      <div className="guide-fighter-meta">
                        必杀：<strong>{fighter.skill}</strong> ｜ AI 流派：<strong>{aiStyleLabel(id)}</strong>
                      </div>
                      <p className="guide-fighter-quote">“{fighter.quote}”</p>
                    </article>
                  )
                })}
              </div>

              <h3>跨级公平对决：左右独立题库 + 伤害倍率</h3>
              <ul className="guide-list">
                <li><strong>独立选库</strong>：左侧（P1）与右侧（P2 / AI）各自通过下拉框独立选择题库——例如哥哥做「初一核心英语词汇」，弟弟做「小学一年级口算」，或者两位同学各选不同薄弱单元同屏 PK。</li>
                <li><strong>手动伤害平衡倍率</strong>：在各自卡片底部点击<strong>「1.0x 默认」</strong>恢复标准伤害，或点击<strong>「自定义」</strong>弹出滑杆气泡（范围 <strong>0.5x – 2.0x</strong>，步进 0.1x），调完点底部<strong>「完成」</strong>收起。比如家长 / 老师可把自己调成 <code>0.7x</code>、把小朋友调成 <code>1.3x</code>，每局都打得难分难解。</li>
              </ul>

              <h3>底部规则摘要条 &amp; 对局规则设置</h3>
              <p>备战大厅底部常驻 6 项当前生效规则胶囊，点击右侧<strong>「修改规则」</strong>弹出规则设置弹窗（修改实时同步并自动保存）：</p>
              <div className="guide-table-wrap">
                <table>
                  <thead>
                    <tr><th>规则项</th><th>可选档位</th><th>默认值</th><th>推荐场景</th></tr>
                  </thead>
                  <tbody>
                    {RULE_ROWS.map((row) => (
                      <tr key={row[0]}>
                        <td><strong>{row[0]}</strong></td>
                        <td>{row[1]}</td>
                        <td><strong>{row[2]}</strong></td>
                        <td>{row[3]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* 04 Battle */}
            <section
              className="guide-section"
              id="battle"
              data-guide-section="battle"
              ref={(element) => { sectionRefs.current.battle = element }}
            >
              <SectionHead section={GUIDE_SECTIONS[3]!} />
              <h3>键盘与触控双操作对照</h3>
              <div className="guide-keymap-grid">
                <article className="guide-card guide-card-red">
                  <h4>玩家 1（左侧 P1） <span className="guide-tag guide-tag-red">左手键区</span></h4>
                  <div className="guide-key-row">
                    <span className="guide-key-label">选择 A / B / C / D：</span>
                    <kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><kbd>F</kbd>
                  </div>
                  <div className="guide-key-row">
                    <span className="guide-key-label">引爆满能必杀：</span>
                    <kbd className="guide-ult-key">W</kbd>
                    <span className="guide-key-label">（备用 <kbd>Q</kbd>）</span>
                  </div>
                </article>
                <article className="guide-card guide-card-cyan">
                  <h4>玩家 2（右侧 P2 · PVP 模式） <span className="guide-tag guide-tag-cyan">右手键区</span></h4>
                  <div className="guide-key-row">
                    <span className="guide-key-label">选择 A / B / C / D：</span>
                    <kbd>J</kbd><kbd>K</kbd><kbd>L</kbd><kbd>;</kbd>
                  </div>
                  <div className="guide-key-row">
                    <span className="guide-key-label">引爆满能必杀：</span>
                    <kbd className="guide-ult-key">I</kbd>
                    <span className="guide-key-label">（备用 <kbd>U</kbd>）</span>
                  </div>
                </article>
              </div>
              <div className="guide-callout guide-callout-tip">
                <strong>触控大屏 / 平板操作：</strong>双方直接点击各自半屏的 4 个选项大按钮即可抢答，支持<strong>双人同时多点触控</strong>；必杀满能后直接点击舞台上方悬浮的发光必杀能量球即可引爆。按 <code>Esc</code> 或点击顶部中央<strong>「Ⅱ 暂停」</strong>可随时防偷看暂停、返回备战大厅或返回首页。
              </div>

              <h3>核心战斗规则与数值</h3>
              <div className="guide-grid-2">
                <article className="guide-card">
                  <h4>普攻、连击与暴击</h4>
                  <ul className="guide-list">
                    <li>基础伤害 <strong>70 HP</strong>（按各自伤害倍率缩放）。</li>
                    <li>连续答对触发连击加成：<strong>100% → 110% → 125%</strong>。</li>
                    <li>每达成 <strong>3 连击</strong>触发暴击额外伤害 <strong>+45 HP</strong> 与专属顿帧震屏。</li>
                  </ul>
                </article>
                <article className="guide-card">
                  <h4>护盾与破盾博弈</h4>
                  <ul className="guide-list">
                    <li>双方开局自带 <strong>1 层能量护盾</strong>，可抵挡下一次攻击的 <strong>70% 伤害</strong>（受击后护盾破碎）。</li>
                    <li>连续答对 <strong>4 题</strong>可自动重铸 1 层护盾。</li>
                    <li>实战策略：尽量先用普攻打碎对手护盾，再引爆必杀，避免大招被减伤 70%！</li>
                  </ul>
                </article>
                <article className="guide-card">
                  <h4>满能必杀与 5 秒防囤积</h4>
                  <ul className="guide-list">
                    <li>每次答对积攒 <strong>1 格能量</strong>，满 <strong>4 格</strong>解锁主动必杀（基础 <strong>190 HP</strong> 重击）。</li>
                    <li>人类玩家满能后有 <strong>5 秒释放窗口</strong>（最后 1.5 秒红光急闪），超时未放能量清零，鼓励果断出手。</li>
                  </ul>
                </article>
                <article className="guide-card">
                  <h4>答错惩罚、英文朗读与局中调参</h4>
                  <ul className="guide-list">
                    <li>答错将立刻显示正确答案，进入递增<strong>硬直锁盘</strong>（1.5s → 2.0s → 上限 3.0s），且对手回复设定血量（默认 +65 HP）。</li>
                    <li>英语题支持点击<strong>「EN 朗读」</strong>按钮触发离线语音朗读。</li>
                    <li>顶部中央<strong>「调参」</strong>按钮可随时拉出抽屉微调音效分轨、动效节奏或直接重开。</li>
                  </ul>
                </article>
              </div>

              <h3>KO 结算与错题复盘</h3>
              <p>血量归零或倒计时结束判定胜负（BO3 自动累计胜场圆点），播放 MVP 过场动画后进入复盘页：展示双方命中率、最高连击、必杀次数与完整<strong>错题清单</strong>（标注你误选的选项与正确答案），点击<strong>「复制错题」</strong>可一键粘贴到笔记或发给家长 / 老师巩固复习。</p>
            </section>

            {/* 05 PVE AI */}
            <section
              className="guide-section"
              id="pve-ai"
              data-guide-section="pve-ai"
              ref={(element) => { sectionRefs.current['pve-ai'] = element }}
            >
              <SectionHead section={GUIDE_SECTIONS[4]!} />
              <div className="guide-table-wrap">
                <table>
                  <thead>
                    <tr><th>难度档位</th><th>目标定位</th><th>典型均速</th><th>基础命中</th><th>必杀策略与红球预警</th></tr>
                  </thead>
                  <tbody>
                    {DIFFICULTY_ROWS.map((row) => (
                      <tr key={row[0]}>
                        <td><strong>{difficultyTitle(row[0])}</strong></td>
                        <td>{row[1]}</td>
                        <td>{row[2]}</td>
                        <td>{difficultyAccuracy(row[0])}</td>
                        <td>{row[3]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h3>读懂 AI 面板的 5 种实时心态</h3>
              <div className="guide-mood-grid">
                <article className="guide-card"><h4>AI 读题思考中 <span className="guide-tag guide-tag-cyan">常规</span></h4><p>根据题干字数与难度以非线性三段曲线读题，偶发短题“一眼秒答”或难题停顿。</p></article>
                <article className="guide-card guide-card-gold"><h4>AI 连击起势 <span className="guide-tag guide-tag-gold">2+ 连击</span></h4><p>进入手感热区，思考提速且命中更稳，此时需要你稳住别乱点送血。</p></article>
                <article className="guide-card guide-card-red"><h4>AI 绝境反扑 <span className="guide-tag guide-tag-red">残血 / 读秒</span></h4><p>己方血量 ≤ 35%、大幅落后或终局 ≤ 15 秒时进入高度专注态反击。</p></article>
                <article className="guide-card guide-card-emerald"><h4>AI 蓄力破盾 <span className="guide-tag guide-tag-emerald">战术等招</span></h4><p>满 4 格能量但你身上有盾时，AI 正在抢答破你的盾！趁它还没破盾抓紧抢血。</p></article>
                <article className="guide-card"><h4>AI 调整节奏 <span className="guide-tag guide-tag-cyan">受震</span></h4><p>刚从硬直恢复或刚吃满你的必杀后，下一题会有短暂心态波动与微减速。</p></article>
                <article className="guide-card"><h4>公平底线保障 <span className="guide-tag guide-tag-gold">红线</span></h4><p>任意难度单题思考绝不低于 <strong>1.35 秒</strong>，必杀危险红球预警绝不低于 <strong>0.45 秒</strong>。</p></article>
              </div>
            </section>

            {/* 06 Banks */}
            <section
              className="guide-section"
              id="banks"
              data-guide-section="banks"
              ref={(element) => { sectionRefs.current.banks = element }}
            >
              <SectionHead section={GUIDE_SECTIONS[5]!} />
              <p>
                <strong>内置 {BUILTIN_BANK_COUNT} 套演示题库：</strong>
                <code>初一核心英语词汇</code>（35 题）、<code>小学一年级口算</code>（35 题）、<code>古诗词与语文常识</code>（35 题）、<code>生活百科与趣味科学</code>（35 题）。
                大屏退出时，工作台<strong>左上角「← 返回」与右上角「关闭 ×」</strong>均可一键返回。
              </p>

              <h3>导入自定义题库（支持 .csv / .xlsx / .json）</h3>
              <div className="guide-tabs" role="tablist" aria-label="题库模板格式">
                {GUIDE_TEMPLATE_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`guide-tab-${tab.id}`}
                    aria-selected={templateTab === tab.id}
                    aria-controls={`guide-panel-${tab.id}`}
                    className="guide-tab-btn"
                    data-guide-tab={tab.id}
                    data-active={templateTab === tab.id ? 'true' : 'false'}
                    onClick={() => setTemplateTab(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div
                className="guide-tab-panel"
                role="tabpanel"
                id={`guide-panel-${activeTab.id}`}
                aria-labelledby={`guide-tab-${activeTab.id}`}
                data-guide-panel={activeTab.id}
              >
                {activeTab.id === 'csv' && (
                  <p>推荐使用 <strong>UTF-8（带 BOM）编码的 <code>.csv</code></strong>（Excel / WPS 双击零乱码），首行表头支持中文或英文列名，每套题库至少 <strong>4 道有效题</strong>：</p>
                )}
                {activeTab.id === 'xlsx' && (
                  <>
                    <p>直接上传标准 <code>.xlsx</code> 工作簿（系统读取第 1 张工作表），列结构与 CSV 完全一致。老旧浏览器（Chrome 80–102）已内置纯 JS 解压回退，同样可以顺畅解析 <code>.xlsx</code>！</p>
                    <div className="guide-callout guide-callout-warn">
                      <strong>Excel 防坑提醒：</strong>在 Excel 中手动输入 <code>3/4</code> 这类分数时，记得先将单元格设为<strong>「文本」格式</strong>或输入 <code>'3/4</code>，防止 Excel 自动把它改成“3月4日”。
                    </div>
                  </>
                )}
                {activeTab.id === 'json' && (
                  <p>支持题目对象数组或带题库名的 <code>{'{ "name": "题库名", "questions": [...] }'}</code> 结构：</p>
                )}
                <div className="guide-code-box">
                  <button
                    type="button"
                    className="guide-copy-btn"
                    data-guide-copy={`template-${activeTab.id}`}
                    onClick={() => void handleCopy(`template-${activeTab.id}`, activeTab.sample)}
                  >
                    <ArcadeIcon name={copiedKey === `template-${activeTab.id}` ? 'check' : 'copy'} size={14} />
                    <span>{copiedKey === `template-${activeTab.id}` ? '已复制' : activeTab.copyLabel}</span>
                  </button>
                  <pre className="guide-code"><code>{activeTab.sample}</code></pre>
                </div>
              </div>

              <h3>导入后查重、日常管理与全量备份</h3>
              <div className="guide-grid-2">
                <article className="guide-card">
                  <h4>智能导入校验与查重</h4>
                  <ul className="guide-list">
                    <li>上传后自动做<strong>两层查重</strong>（库内题干重复 + 与已有自定义库重复），逐行定位错行原因。</li>
                    <li>预览确认无误后点击「确认入库」，可一键直接设为 P1 / P2 当前对决题库。</li>
                  </ul>
                </article>
                <article className="guide-card">
                  <h4>分类、编辑与单题屏蔽</h4>
                  <ul className="guide-list">
                    <li>左侧支持新建 / 重命名 / 删除一级分类（拖放或下拉归类），管理几十套学科题库井井有条。</li>
                    <li>右侧支持<strong>关键词检索、状态筛选、20 / 50 分页</strong>、单题手动新增与编辑（保存前展示前后 Diff 对比）。</li>
                    <li>为保留原题留档，自定义题库采用<strong>单题屏蔽</strong>而非删除（每套最少保持 4 道启用题）。</li>
                  </ul>
                </article>
              </div>

              <div className="guide-callout guide-callout-danger">
                <strong>离线版 / 换电脑必看——「备份 / 迁移」防丢题库：</strong>
                <p>
                  所有自定义题库均保存在本地浏览器 IndexedDB 中。若在教室公用电脑重装系统、清理浏览器缓存，或在 <code>file://</code> 离线模式下移动了 HTML 文件位置，浏览器可能会重置本地存储。
                </p>
                <p>
                  <strong>强烈建议</strong>每次整理完新题库后，点击题库管理中心顶栏<strong>「备份 / 迁移」→「导出全部备份 (.json)」</strong>保存到 U 盘或网盘；换电脑后点<strong>「从备份恢复 / 迁移」</strong>即可选择「合并恢复」或「全量覆盖恢复」，1 秒找回全部分类、题库与屏蔽状态！
                </p>
              </div>
            </section>

            {/* 07 AI skill */}
            <section
              className="guide-section"
              id="ai-skill"
              data-guide-section="ai-skill"
              ref={(element) => { sectionRefs.current['ai-skill'] = element }}
            >
              <SectionHead section={GUIDE_SECTIONS[6]!} />
              <p>
                项目内置并开源了零依赖 Python 3 题库制作技能包 <code>quiz-clash-bank-builder</code>（兼容 WorkBuddy / Claude Code / Antigravity / Codex / OpenClaw / Trae 等 AI Agent）：
              </p>
              <ul className="guide-list">
                <li><strong>在线安装指南页</strong>：<a href={SKILL_PAGE_URL} target="_blank" rel="noopener noreferrer">{SKILL_PAGE_URL}</a></li>
                <li><strong>开源技能源码目录</strong>：<a href={OSS_SKILL_DIR_URL} target="_blank" rel="noopener noreferrer">github.com/kbtime/zhiren-quiz-clash/tree/main/skills/quiz-clash-bank-builder</a></li>
                <li><strong>默认输出</strong>：1 个 <strong>UTF-8 BOM <code>.csv</code></strong> 文件（简洁不混淆，Excel / WPS 双击无乱码；如明确需要含分数防变日期的 Excel，可加一句“输出 Excel 格式”按需导出 <code>.xlsx</code>）。</li>
                <li><strong>完整安装说明</strong>：<a href={SKILL_INSTALL_DOC_URL} target="_blank" rel="noopener noreferrer">{SKILL_INSTALL_DOC_URL}</a></li>
              </ul>

              <h3>第 1 步：发给你的 AI 助手完成自动安装（一键复制）</h3>
              <div className="guide-code-box">
                <button
                  type="button"
                  className="guide-copy-btn"
                  data-guide-copy="skill-prompt"
                  onClick={() => void handleCopy('skill-prompt', SKILL_INSTALL_PROMPT)}
                >
                  <ArcadeIcon name={copiedKey === 'skill-prompt' ? 'check' : 'copy'} size={14} />
                  <span>{copiedKey === 'skill-prompt' ? '已复制' : '复制提示词'}</span>
                </button>
                <pre className="guide-code"><code>{SKILL_INSTALL_PROMPT}</code></pre>
              </div>

              <h3>第 2 步：直接把资料发给 AI 出题</h3>
              <p>安装完成后，只需把讲义、错题照片文字、课文或单词表贴给 AI，说一句：<em>“把这份初二物理力学笔记提炼成 30 道《智刃对决》题库，保存到桌面”</em>，AI 会自动校验选项格式与答案合法性，拖进游戏的「题库管理中心」就能立刻开战！</p>
            </section>

            {/* 08 FAQ & license */}
            <section
              className="guide-section"
              id="faq"
              data-guide-section="faq"
              ref={(element) => { sectionRefs.current.faq = element }}
            >
              <SectionHead section={GUIDE_SECTIONS[7]!} />
              <details className="guide-faq" open>
                <summary>Q1：打开游戏后没有声音怎么办？</summary>
                <p>现代浏览器禁止网页在未交互前自动播放音频。请先点击首页任意按钮（或点一次顶栏「音效」开关），系统会自动解锁街机分层音效；如仍无声，请检查电脑 / 触控电视本身是否静音，或在局中点击「调参」确认 BGM / 音效 / 配音勾选均已打开。</p>
              </details>
              <details className="guide-faq">
                <summary>Q2：学校希沃大屏不能连外网、浏览器版本也很旧，能正常玩和导入 Excel 题库吗？</summary>
                <p>完全可以！请提前在有网电脑从 <a href={OSS_DOWNLOAD_CENTER_URL} target="_blank" rel="noopener noreferrer">zhiren.17m.top/downloads/</a> 下载离线解压包拷到 U 盘，解压后直接双击 <code>智刃对决-直接双击打开.html</code>。系统已针对 Chrome 80+ / Safari 14+ 做深度兼容，并内置纯 JS 解压引擎与 FileReader 降级，老旧浏览器同样支持 <code>.xlsx</code> / <code>.csv</code> / <code>.json</code> 导入。</p>
              </details>
              <details className="guide-faq">
                <summary>Q3：在教室公用电脑导入了很多自定义题库，下次上课会丢吗？</summary>
                <p>如果教室电脑装有还原卡、清缓存，或者在 <code>file://</code> 下移动了离线 HTML 路径，本地数据可能被清空。请务必在「题库管理中心 → 备份 / 迁移」中导出 <code>.json</code> 全量备份随身留在 U 盘，上课导入备份文件 1 秒恢复全套题库。</p>
              </details>
              <details className="guide-faq">
                <summary>Q4：老师可以在学校课堂免费给学生用吗？可以拿去做商业产品吗？</summary>
                <p><strong>课堂教学完全免费允许！</strong>本项目采用 <strong>{APP_LICENSE_LABEL}</strong>（署名-非商业性使用-相同方式共享）协议：允许个人学习、家庭亲子、学校 / 机构教师在课堂中免费给学生使用以及非商业学术研究；二次修改或分发必须同样采用 {APP_LICENSE_LABEL} 开源并完整保留作者 <code>{APP_AUTHOR}</code> 署名；<strong>严禁</strong>售卖、嵌入收费教育产品 / SaaS / 付费课程平台、商业外包二次开发或抹除版权信息，商业授权请单独联系作者 <code>{APP_AUTHOR}</code>。</p>
              </details>

              <h3>官方全部入口速查</h3>
              <div className="guide-table-wrap">
                <table>
                  <thead><tr><th>入口名称</th><th>直达地址</th><th>用途</th></tr></thead>
                  <tbody>
                    <tr><td><strong>在线正式版</strong></td><td><a href={OSS_ONLINE_URL} target="_blank" rel="noopener noreferrer">{OSS_ONLINE_URL}</a></td><td>打开即玩，自动同步最新版</td></tr>
                    <tr><td><strong>国内高速下载中心</strong></td><td><a href={OSS_DOWNLOAD_CENTER_URL} target="_blank" rel="noopener noreferrer">{OSS_DOWNLOAD_CENTER_URL}</a></td><td>免翻墙高速下载离线解压包与源码包</td></tr>
                    <tr><td><strong>离线解压包直链</strong></td><td><a href={OSS_OFFLINE_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">{OSS_OFFLINE_DOWNLOAD_URL}</a></td><td>下载最新离线 zip（含图文版《使用指南.html》）</td></tr>
                    <tr><td><strong>源码打包直链</strong></td><td><a href={OSS_SOURCE_ZIP_URL} target="_blank" rel="noopener noreferrer">{OSS_SOURCE_ZIP_URL}</a></td><td>下载主分支源码 zip</td></tr>
                    <tr><td><strong>AI 制题技能站</strong></td><td><a href={SKILL_PAGE_URL} target="_blank" rel="noopener noreferrer">{SKILL_PAGE_URL}</a></td><td>AI Agent 自动安装指南与技能压缩包</td></tr>
                    <tr><td><strong>GitHub 开源仓库</strong></td><td><a href={OSS_REPO_URL} target="_blank" rel="noopener noreferrer">{OSS_REPO_URL}</a></td><td>公开源码、Releases 与 Issue 交流</td></tr>
                  </tbody>
                </table>
              </div>

              <div className="guide-license-card">
                <div className="guide-license-head">
                  <ArcadeIcon name="shield" size={18} />
                  <strong>{APP_LICENSE_LABEL} 授权边界</strong>
                </div>
                <p>
                  Copyright &copy; 2026 {APP_AUTHOR}。允许个人学习、家庭亲子、学校 / 机构教师课堂免费教学与非商业学术研究；二次修改或再分发必须继续以 {APP_LICENSE_LABEL} 开源并完整保留作者 {APP_AUTHOR} 署名；严禁售卖、嵌入收费产品 / 课程或商业二次开发。商业授权请单独联系 {APP_AUTHOR}。
                </p>
              </div>
            </section>
          </div>
        </div>

        <footer className="guide-modal-foot">
          <span className="guide-modal-copy">&copy; 2026 {APP_AUTHOR} · {APP_LICENSE_LABEL}</span>
          <button type="button" className="guide-foot-close" onClick={onClose}>
            <ArcadeIcon name="close" size={15} />
            <span>关闭指南</span>
          </button>
        </footer>
      </section>
    </div>
  )
}

function SectionHead({ section }: { section: GuideSectionDef }) {
  return (
    <header className="guide-section-head">
      <span className="guide-section-icon" aria-hidden="true">
        <ArcadeIcon name={section.icon} size={20} />
      </span>
      <div>
        <h2>{section.title}</h2>
        <p>{section.desc}</p>
      </div>
    </header>
  )
}
