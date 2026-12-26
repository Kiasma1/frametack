# ![FrameTack](banner.png)

<p align="center"><a href="README.md" lang="en">English</a> · <strong>简体中文</strong></p>

**把批注钉在界面上，对照新旧版本，给每个已修复的问题留下复验证据。**

FrameTack 是一个本地评审画布，支持交互式 HTML 原型和应用截图。你可以在浏览器里操作原型，用滑块或像素差异查看变化，再把整个画布导出为单个 HTML 文件。对方离线批注并交回副本后，编程助手可以通过 JSON 读取决定和坐标。

[体验示例](#体验示例) · [评审文件夹](#评审文件夹) · [对比两个版本](#对比两个版本) · [与智能体配合](#与智能体配合) · [文件格式](docs/format.md)

## 体验示例

安装 **Node.js 22 或更高版本** 和 npm 后，直接从 GitHub 安装。

```sh
npm install -g https://github.com/Kiasma1/frametack/archive/refs/heads/main.tar.gz
frametack --demo
```

示例会打开一份临时的手记项目。双击一个搜索框方案，试着输入“收藏”，按 Esc 返回画布。你可以在具体位置添加批注，也可以采纳或弃用某个方案。界面和示例内容使用简体中文。

![真实示例画布展示 14 张手记界面、方案连线、定位批注和最终页面](docs/board.png)

## 评审文件夹

把自包含的 UTF-8 HTML 文件以及 PNG、JPEG 或 WebP 截图放进专用目录，用子目录分组。以下示例使用名为 `screens` 的目录。

```sh
frametack screens --reuse --no-open
```

打开终端打印的本机地址，保留这个终端。在另一个终端里可以找回地址、读取反馈或导出画布。

```sh
frametack url screens
frametack feedback screens --json
frametack export screens --out review.html
```

把 `review.html` 交给评审者。对方不用安装 FrameTack，直接打开文件即可添加评论，点击**保存副本**交回新文件。如果文件名是 `returned.html`，运行 `frametack feedback returned.html --json` 读取结果。离线副本和原画布分别保存。需要一张空白画布时，运行 `frametack export --blank --out blank.html`。

本地服务监听 `127.0.0.1`。画框以原文件相对路径为编号，沿用 `.html-canvas/` 目录保存评审决定，以兼容历史记录。保留画布时请一并保留这个目录。分享前检查文件中的隐私信息。浏览器预览可能执行原型脚本，请只打开可信原型。命令行读取反馈时仅解析内嵌数据。

## 对比两个版本

查看和导出现有文件只需要 Node.js。使用 `capture` 和 `audit --scan` 时，请在已激活的 Python 3 环境安装 Pillow。需要重放离线网页操作时，再安装 Python Playwright 和浏览器。

```sh
python -m pip install Pillow
python -m pip install playwright
python -m playwright install chromium
```

将下面的内容保存为 `plan.json`，与两个截图目录放在同一级。两个目录下的 `search.png` 会自动配对。请按实际设备修改平台和缩放比例。

```json
{
  "items": [
    {"source":"before","group":"Before","platform":"Windows","version":"A","scale":1},
    {"source":"after","group":"After","parentGroup":"Before","platform":"Windows","version":"B","scale":1}
  ]
}
```

```sh
frametack capture plan.json --out comparison
frametack audit comparison --scan
frametack comparison
```

首次采集使用新目录。向现有画布添加复查图时，在第二份计划里只列新组，运行 `frametack capture next.json --append comparison`。选择尺寸和缩放一致的画框做对比。像素差异能指出哪里变了，判断修复是否有效还需复测实际操作。

## 与智能体配合

[App UI Review](https://github.com/Kiasma1/app-ui-review/blob/main/README.zh-CN.md) 负责规划覆盖范围、整理操作证据并生成报告。FrameTack 提供评审画布和命令行工具。[FrameTack 技能](skills/frametack/SKILL.md) 提供可选的评审操作指引。要使用它，把整个 `skills/frametack` 文件夹复制到智能体的技能目录。

| 任务 | 操作 |
| --- | --- |
| 采集离线网页的多个状态 | 在[采集计划](skills/frametack/SKILL.md)里设置 `viewports` 和 `states` |
| 导入 Windows、Android、iOS 界面 | 提供设备或测试工具采集的截图 |
| 把审核过的问题标到图上 | `frametack audit comparison --findings findings.json` |
| 采纳、复查、验证或重新打开问题 | `frametack track comparison --changes events.json` |
| 读取决定、评论和复测证据 | `frametack feedback comparison --json` |

以上面的搜索页为例，把下面的数组保存为 `findings.json`。坐标从左上角开始，范围为 0 到 1。批注由评审者提供，FrameTack 不会把截图发送给 AI 服务。

```json
[{"frame":"Before/search.html","id":"SEARCH-01","x":0.86,"y":0.12,"severity":"major","text":"输入较长的查询词后，清除按钮挡住了最后一个字。"}]
```

问题从 `open` 经 `accepted`、`ready` 到 `verified`。标记验证通过时，需要引用另一张尺寸和缩放一致的复查图。替换原图或证据后，结论可能过期。详见[复核流程](skills/frametack/SKILL.md)和[格式说明](docs/format.md)。

## 开发与致谢

在源码目录运行 `node bin/frametack.mjs --demo` 体验画布。依次运行 `npm ci`、`npm test` 和 `npm run test:browser` 执行测试。浏览器测试使用 Chrome。设置 `FRAMETACK_WEB_TEST=1` 可一并运行 Python 网页采集测试。

FrameTack 基于 tt-a1i 的 [HTML Canvas](https://github.com/tt-a1i/html-canvas)，沿用 [MIT 许可证](LICENSE)。本版增加了截图采集、网页多状态重放、版本对比和带证据的问题追踪。手记示例为虚构内容，包含四张 AI 生成的风景图。横幅为 FrameTack 专门生成。
