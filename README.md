<div align="center">

<samp>◈ &nbsp; GAME LAB / PLAYABLE EXHIBITS &nbsp; ◈</samp>

# Indie Game Lab

**三扇门，三种手感。**

*到月面开车，钻进沙发底摸金，或者把一只猫滚过浮空岛。*

`BROWSER GAMES`　`SINGLE-HTML BUILDS`　`WEBGL 2 / CANVAS 2D`

[**打开在线试玩展厅 →**](https://audrey-cn.github.io/indie-game-lab/)　◆　[项目详情](#-项目详情)　◆　[目录与构建](#-目录结构)

[分享试玩体验 · Player feedback](https://github.com/Audrey-cn/indie-game-lab/issues/new?template=playtest.yml)　只说一个瞬间就好。你想做什么，游戏给了什么反馈？

</div>

---

[第一次贡献](CONTRIBUTING.md#first-pr) · [可认领任务](https://github.com/Audrey-cn/indie-game-lab/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22)　第一根手指被系统取消，第二根接管后，迟到的旧事件不应让角色停下来。无需手机或美术资源制作。

## 🖼️ 试玩展品

| 01 / 月面采集站 | 02 / 半夜扫地机：客厅摸金 | 03 / 魔女猫球 |
| :---: | :---: | :---: |
| ![月面采集站：月面任务](projects/lunar-field-station/media/showcase-campaign-2.jpg) | ![半夜扫地机：客厅搜打撤](projects/roomba-raid/src/sprites/poster-win-3star.webp) | ![魔女猫球：童话浮空岛](projects/meowball-rush/media/cover.webp) |
| **开车 · 探索 · 看月面光影** | **搜刮 · 升级 · 在电量用完前撤离** | **滚动 · 控惯性 · 过浮空赛道** |
| [▶ 试玩](https://audrey-cn.github.io/indie-game-lab/projects/lunar-field-station/) · [渲染拆解](projects/lunar-field-station/docs/RENDERING_BREAKDOWN.md) | [▶ 试玩](https://audrey-cn.github.io/indie-game-lab/projects/roomba-raid/) · [玩法设计](projects/roomba-raid/docs/DESIGN_MINDMAP_AND_LOOPS.md) | [▶ 试玩](https://audrey-cn.github.io/indie-game-lab/projects/meowball-rush/) · [项目文件](projects/meowball-rush/) |

**来玩：** 从一个展品开始。**来拆：** 对比月面的渲染、扫地机的直接反馈、猫球的惯性。三个项目的渲染路线和操作不一样，不是同一套游戏换皮。

> 三个项目都提供单 HTML 构建。3D 项目仍取决于浏览器与硬件加速；网页打开不等于图形场景一定能跑。在线版本与仓库文件的发布时间也可能不同。

---

## 🗂️ 目录结构

本仓库采用 **Monorepo 多项目结构**。每个子目录保存各自的源码、设计文档和单文件产物：

```text
.
├── index.html                        # GitHub Pages 在线试玩总导航页
├── README.md                         # 仓库总览与项目索引
└── projects/
    ├── lunar-field-station/          # [01] 月面采集站（Three.js WebGL 2 3D 技术切片）
    ├── roomba-raid/                  # [02] 半夜扫地机：客厅摸金（肉鸽 × 轻度搜打撤）
    └── meowball-rush/                # [03] 魔女猫球（赛璐璐 3D 物理仓鼠球）
```

---

## 🎯 项目详情

### 01 · 月面采集站（Lunar Field Station）
- **定位**：偏 3D 引擎与渲染工程展示的轻量化技术切片（Three.js / WebGL 2 / 单文件 HTML）
- **核心亮点**：自定义 PCSS 软阴影 + 双边 SSAO + HDR Selective Bloom + 120Hz 6 轮悬架物理 + 0 字节程序化 Web Audio 合成器；包含「完整任务 2.0」「深空搜打撤与 3D 变形机库」「星际磁吸竞速」三大模式及手机竖/横屏适配。
- **入口**：
  - [进入子项目文档与源码](./projects/lunar-field-station/README.md) · [English README](./projects/lunar-field-station/README.en.md)
  - [在线试玩](https://audrey-cn.github.io/indie-game-lab/projects/lunar-field-station/) · [开启 F2 渲染调试面板](https://audrey-cn.github.io/indie-game-lab/projects/lunar-field-station/?debug=1)
  - [玩法与系统设计白皮书](./projects/lunar-field-station/docs/GAME_DESIGN.md) · [系统架构](./projects/lunar-field-station/docs/ARCHITECTURE.md) · [渲染管线拆解](./projects/lunar-field-station/docs/RENDERING_BREAKDOWN.md)

```sh
# 独立构建「月面采集站」
cd projects/lunar-field-station && npm install && npm run build
```

### 02 · 半夜扫地机：客厅摸金（Roomba Raid）
- **定位**：面向微信小游戏与 X 即点即玩的男女通吃荒诞日常爽游（单手竖屏优先，兼容 PC），Canvas 2D 单文件
- **核心亮点**：
  - 圆形大眼扫地机器人半夜客厅大战毛球/臭袜子/乐高雷，狂吸沙发缝大金（单只耳机/私房钱/金猫罐），在电量耗尽前冲回充电底座撤离；
  - **5 张统一手绘 WebP 海报地图**渐进解锁、3×9 天赋树、8 配饰、4 大超武进化组合技；
  - **v0.8–v0.9 战斗与视听升级**：超频边刷、穿透/散射/弹射弹幕、顿帧与撞墙击飞（Hitstop / Wall-Slam）、分级红箱与光环精英、5 秒波次喘息与场内互动玩具、手绘漫画风 VFX 精灵图（斩击/爆裂/火焰/边刷）以及混响 FM Rhodes Lo-Fi Funk 音频引擎；
  - 内置「机身整活改装 + 沙发底藏宝展柜 + 每日同图种子 + 朋友翻车点异步舔包链接」与 IAA 卡点商业闭环。
- **入口**：
  - [在线试玩](https://audrey-cn.github.io/indie-game-lab/projects/roomba-raid/) · [体验朋友舔包链接](https://audrey-cn.github.io/indie-game-lab/projects/roomba-raid/?seed=20261122&drop=Audrey:28000:catcan)
  - [子项目文档](./projects/roomba-raid/README.md) · [设计思维导图与商业闭环](./projects/roomba-raid/docs/DESIGN_MINDMAP_AND_LOOPS.md) · [概念美术设定稿](./projects/roomba-raid/art/concept-sheets/)

### 03 · 魔女猫球（Meowball Rush）
- **定位**：逆向复刻经典《仓鼠球》成瘾物理玩法 + 《魔女之泉》3D 赛璐璐童话画风的轻量化单文件 3D 动作竞速（Three.js / 单文件）
- **核心亮点**：
  - 滑鼠推球惯性漂移与调优坡面重力物理、摆锤物理动量击飞（非一碰即死）、剩余时间结转锦标赛机制；
  - **9 款百变萌猫魔法球** + **10 大浮空立体机关赛道**；
  - **v0.2–v0.3 童话美术升级**：实时软阴影、多材质悬崖与草地浮空岛、木条绳索吊桥、绘本风树木与飘落花瓣、厚云海与渐变天穹、月纹拱门、彩虹丝带拖尾，并预留 GLB 模型挂载钩子。
- **入口**：
  - [在线试玩](https://audrey-cn.github.io/indie-game-lab/projects/meowball-rush/) · [查看源码](./projects/meowball-rush/)

```sh
# 独立构建「魔女猫球」
cd projects/meowball-rush && npm install && npm run build
```

---

## 🤝 开放协作：欢迎 Fork、魔改、提 Issue 与 PR

本实验室的所有单文件离线小游戏都鼓励 **Fork、魔改二创、提 Issue 反馈与提交 Pull Request**！无论你是想换皮肤、加新关卡/新玩法、反馈手机/浏览器适配 Bug，还是交流单文件小游戏的工程技巧，都非常欢迎：

- **欢迎 Fork & 二创** —— 直接拉走代码自由魔改，做出你自己的创意版本！
- **欢迎提 [Issue](https://github.com/Audrey-cn/indie-game-lab/issues)** —— 玩法建议、手感/数值反馈、Bug 报告随时欢迎。
- **欢迎提 [PR](https://github.com/Audrey-cn/indie-game-lab/pulls)** —— 优化手感、修 Bug 或贡献新内容，统统欢迎！

<sub>*Open Collaboration: Forks, remixes, [Issues](https://github.com/Audrey-cn/indie-game-lab/issues), and [PRs](https://github.com/Audrey-cn/indie-game-lab/pulls) are all warmly welcome!*</sub>

## 维护者立场 · 开放研究

我反对 [Anthropic 对语言模型预训练研究采取的内外差别政策](https://www.anthropic.com/news/expanding-safeguards-ai-research)。我请求 Anthropic 及代表其行事的组织和个人自愿停止将本项目用于模型训练、评测或改进 Claude 和 Claude Code。

这是我作为维护者的个人请求，不改变现有授权，不授予额外权利，也不限制独立开发者选择工具。
