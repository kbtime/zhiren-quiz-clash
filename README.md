# 智刃对决 · QUIZ CLASH

> 全学科跨级答题格斗 · 纯前端 · 零后端 · 断网可玩

《智刃对决 · QUIZ CLASH》是一款把「答题」和「街机格斗」揉在一起的本地双人 / 单机对战游戏：
答对出招连击、答错锁盘回血、满 4 格能量手动引爆必杀。零后端、零账号、纯本地运行，
专为教室触控大屏、家庭亲子与老旧电脑设计。

- 在线体验：<https://zhiren.17m.top/>
- 国内高速下载中心：<https://zhiren.17m.top/downloads/>
- 开源仓库：<https://github.com/kbtime/zhiren-quiz-clash>
- 离线解压即用包（国内直链）：<https://zhiren.17m.top/downloads/quiz-clash-offline-latest.zip>
- 源码打包（国内直链）：<https://zhiren.17m.top/downloads/quiz-clash-source-latest.zip>
- 海外 / 开源镜像：<https://github.com/kbtime/zhiren-quiz-clash/releases/latest>
- 作者：lhong · 协议：CC BY-NC-SA 4.0（非商业 · 相同方式共享）

---

## 版权声明与公众号【宏大大的AI幻觉】

**本系统由 廖宏（lhong） 独立设计并开发完成**

《智刃对决 · QUIZ CLASH》全部源码、交互设计与配套工具均由 **廖宏（lhong）** 独立研发维护，保留全部版权。本项目按 **CC BY-NC-SA 4.0** 协议开源共享：**个人学习、家庭亲子与学校课堂免费教学可放心使用**；衍生修改须同等开源并保留原作者署名；禁止任何未经书面授权的商业使用。有更多学科题库定制需求、版本更新获取、AI 教育工具交流，或洽谈商业授权与合作，欢迎微信扫码关注公众号 **【宏大大的AI幻觉】** 联系作者。

<img src="./src/assets/wechat-qr.jpg" alt="微信公众号：宏大大的AI幻觉" width="168" />

公众号：宏大大的AI幻觉 · 微信扫码关注，获取更新与更多服务。

---

## 特性一览（v1.14.1）

- **6 位潮流斗士**：星语、凌风、赤焰、雷盾、零号机、小闪电，全员 4 姿态专属精灵与差异化必杀 VFX。
- **零依赖 Canvas 2D 舞台**：无 PixiJS / 无 WebGL 依赖，进战仅按需加载当前 2 位斗士贴图，低端设备也能稳定 60 FPS。
- **双人对战 + 单机拟人博弈 AI**：左右独立题库公平对决；单机模式提供新手 / 进阶 / 宗师 3 档 AI，题目越长 / 越难读题越久，会感知玩家答题节奏、在连击 / 绝境 / 调整节奏 / 蓄力破盾五种心态间切换，宗师还会先破盾再交必杀。
- **完整赛制与规则**：BO1 / BO3、4 档血量、0.5x–2.0x 伤害倍率、答错回血、必杀 5s 限时防囤积。
- **街机音频**：战斗 BGM + 选角大厅 BGM 双曲目、必杀喊招、KO 播报、分层打击音效，全部本地内联。
- **零依赖题库解析**：内置 `microXlsx` 手写 OOXML 解析器，支持 `.xlsx` / `.csv` / `.json` 导入、查重、校验与模板下载。
- **老旧浏览器深度兼容**：针对 Chrome 80+ / Safari 14+ 做了完整降级——纯 JS RFC1951 raw-inflate 回退、`FileReader` 文件读取回退、`decodeAudioData` 回调 / Promise 双形态兼容、CSS `vh` / 传统定位 / 静态色彩回退。
- **离线解压发行包**：`npm run package:offline` 生成单文件离线 HTML + 使用说明 + 示例题库 + 协议的 zip，双击即玩、`file://` 零外部请求。
- **首页内置系统使用指南（v1.14.0）**：首页顶栏最左侧与底栏均提供醒目「使用指南」入口，按需加载完整 8 大模块交互式图文手册（快速上手 / 首页功能 / 备战大厅 / 对战机制 / PVE 拟人 AI / 题库管理 / AI 一键出题 / FAQ 与授权），支持目录平滑滚动、CSV / XLSX / JSON 模板 Tab 与一键复制、`Esc` / 遮罩关闭；在线版与 `file://` 离线单文件版均可 100% 本地运行。
- **大屏触控导航 / 退出显性化**：全站统一 44px 返回胶囊（`arrow-left` 几何 SVG 图标）、带中文「关闭」文字的红色提示关闭胶囊与 38px 高对比「取消 / 返回」次按钮；题库管理中心、开源弹窗、规则弹窗、伤害倍率气泡、调参抽屉均同时提供右上角与底部双退出入口，2 米外触控大屏一眼可辨、一点即退。
- **作者版权与公众号二维码（v1.14.1）**：首页「使用指南」「开源 & 离线版」弹窗、离线解压包图文手册与公开仓 README 顶部均醒目标注「本系统由廖宏（lhong）独立设计并开发完成」及 CC BY-NC-SA 4.0 授权边界，并内嵌微信公众号【宏大大的AI幻觉】二维码；离线包内二维码以 base64 内联，断网双击即可显示与扫码，零外网请求。

---

## PVE 拟人博弈 AI（v1.13.0）

单机模式不再是固定节拍器：AI 会像真人一样读题、犹豫、被对手速度带节奏，也会在劣势时反扑。

- **题目感知**：汉字按 1.0、英文 / 数字按 0.45 折算等效阅读量，短题快答、长题慢读，并叠加题目难度系数。
- **非均匀分布**：约 12% 概率「一眼秒答」、约 12% 概率「卡壳犹豫」，其余走近似三角 / 右偏的拟人曲线。
- **有界节奏感知**：只参考玩家**已完成**作答的移动平均耗时，宗师会被快攻带快、新手档会给慢速小朋友留出更多思考时间，但响应严格有界，绝不无限加速或摆烂。
- **五态心态**：`AI 读题思考中 / AI 连击起势 / AI 绝境反扑 / AI 调整节奏 / AI 蓄力破盾`，右侧面板实时展示。
- **战术必杀**：斩杀与残血绝境会果断速放，宗师在对手带盾时会先蓄力等破盾再交必杀；任何难度都先完整走完危险红球预警。
- **绝对公平**：AI 全部随机数来自同一确定性随机源（同一 `seed` 可逐帧复现），绝不偷看玩家实时按键或未翻开的题目；单题思考时间人类下限 `≥ 1350ms`，必杀预警下限 `≥ 450ms`。
- **六角色轻量个性**：凌风 / 小闪电偏快攻连击，雷盾 / 星语偏沉稳高命中，赤焰 / 零号机偏高压果断，差异幅度控制在 ±10% 内，不破坏三档难度校准。

---

## 离线解压即用（电脑 / 希沃触控电视）

1. 打开国内高速下载中心 <https://zhiren.17m.top/downloads/>，或直接下载 `quiz-clash-offline-latest.zip`（国内直链，免翻墙）；海外 / 开源镜像可访问 [GitHub Releases](https://github.com/kbtime/zhiren-quiz-clash/releases/latest) 下载 `quiz-clash-offline-v*.zip`。
2. 解压到任意本地文件夹。
3. 双击「智刃对决-直接双击打开.html」，无需联网、无需安装任何运行时。
4. 压缩包顶层同时附带 **「使用指南.html」**：可双击查看图文版完整手册（8 大模块、离线可用、零外网请求）；也可在游戏首页右上角点击「使用指南」打开同一份交互式指南。
5. 教室希沃等触控大屏建议按 `F11` 进入全屏；支持双人同屏多点触控。

离线单文件版本会把角色图、音频与样式全部内联进 HTML，`file://` 协议下不会产生任何外部
资源请求，因此断网、旧电脑、教室大屏都可以直接玩。

> 提示：浏览器本地存储空间有限，重装系统、清理浏览器数据或移动文件都可能导致自定义题库
> 丢失。请在「题库管理中心 → 备份 / 迁移」中定期执行「全量备份导出」，将 `.json` 备份另存
> 到网盘或 U 盘。

---

## 本地开发

环境要求：Node.js `^22.12.0`（npm 10+）。

```bash
npm ci                 # 安装依赖
npm run dev            # 本地开发服务器
npm run test           # Vitest 单元测试
npm run typecheck      # TypeScript 类型检查
npm run build          # 在线静态构建 -> dist/
npm run build:offline  # 离线单文件构建 -> dist-offline/index.html
npm run check          # 测试 + 类型检查 + 在线构建 + 离线构建
npm run package:offline # 打包 release-artifacts/quiz-clash-offline-v<version>.zip + .sha256
```

打包脚本只依赖 Python 3 标准库（零 `pip` 依赖）：

```bash
python3 scripts/package-offline-bundle.py --build
```

---

## 自定义题库

在首页进入「题库管理中心」即可导入 `.xlsx` / `.csv` / `.json`：

- 列顺序建议：`题目 / 选项A / 选项B / 选项C / 选项D / 答案`，可选 `朗读文本 / 标签 / 难度 / 解析 / 音标`。
- 答案列填写 `A` / `B` / `C` / `D`；每套题库至少需要 4 道有效题目。
- 导入时自动完成重名与题干查重、格式校验、逐行错误定位，并支持单题编辑、屏蔽、分页检索与全量备份迁移。
- 示例模板见 `skills/quiz-clash-bank-builder/examples/`。

### AI 制题 Skill

仓库内置零依赖的 AI 制题 Skill `skills/quiz-clash-bank-builder`：把笔记、Markdown、TXT、PDF、
Word 等资料交给 AI，即可批量生成 100% 通过导入校验的题库文件。

- Skill 目录：<https://github.com/kbtime/zhiren-quiz-clash/tree/main/skills/quiz-clash-bank-builder>
- 安装与自检说明见该目录下 `INSTALL.md`，构建脚本为 `scripts/build_bank.py`（仅需 Python 3.9+ 标准库）。

---

## 操作说明

| 操作 | 玩家 1（左） | 玩家 2（右） |
| --- | --- | --- |
| 选择 A / B / C / D | `A` `S` `D` `F` | `J` `K` `L` `;` |
| 引爆必杀 | `W` | `I` |
| 暂停 / 防偷看 | `Esc` | `Esc` |

触屏设备上，双方可直接点击各自半屏的选项按钮与必杀能量球，支持多点触控。

---

## 授权协议（CC BY-NC-SA 4.0）

Copyright (c) 2026 lhong

本项目除另有注明外，均以 **Creative Commons Attribution-NonCommercial-ShareAlike 4.0
International（CC BY-NC-SA 4.0）** 协议授权。完整法律条文见仓库根目录 [`LICENSE`](LICENSE)，
第三方组件许可见 [`NOTICE`](NOTICE)。

**允许**

- 个人学习与自用；
- 家庭亲子非商业使用；
- 学校 / 机构教师在课堂中直接面向学生免费教学使用；
- 非商业学术研究。

**强传染（ShareAlike）**

任何修改、二次开发或重新分发，必须继续以 CC BY-NC-SA 4.0 相同协议公开源码，并完整保留
原作者 `lhong` 的版权署名与声明。

**禁止商业使用（NonCommercial）**

严禁直接或变相售卖本软件或其衍生版本；严禁嵌入收费教育产品、SaaS、付费课程平台；严禁用于
商业外包开发；严禁抹除或篡改 `lhong` 版权信息。如需商业授权，须单独联系作者 `lhong`。

---

## 第三方开源组件

| 组件 | 许可 |
| --- | --- |
| React / React DOM | MIT |
| Vite | MIT |
| @fontsource-variable/oswald | SIL OFL-1.1 |

完整声明见 [`NOTICE`](NOTICE)。第三方组件仍适用其各自许可，本项目的 CC BY-NC-SA 4.0
授权不改变这些第三方组件原有的权利与义务。
