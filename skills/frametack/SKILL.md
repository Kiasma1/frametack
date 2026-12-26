---
name: frametack
description: "用 FrameTack 比较可交互 HTML 原型和 Windows、iOS、Android 应用截图，后台采集多尺寸状态，进行界面审核、AI 定位批注、版本差异与修复复核。适用于原型选型、截图审图、UI 评审、离线画布回收。"
---

# FrameTack

[获取 FrameTack CLI](https://github.com/Kiasma1/frametack) · [安装与使用](https://github.com/Kiasma1/frametack/blob/main/README.zh-CN.md)

先确定用户要选方案、检查成品还是验证修复。普通 HTML 对比直接开画布。成品评审先固定版本、任务、数据与需要覆盖的界面状态，保留原图。只做评审时保留产品源码原样。

## 准备画面

在项目中用 Node 22+ 运行 `frametack --help`。安装后应列出 capture、audit、track。源码检出时可改用 `node <repo>/bin/frametack.mjs`。只收集获准共享的文件，使用专用评审目录。命令的制品路径用新名字，保留被评论过的版本。

- **可操作 HTML**。一个 UTF-8 自包含 HTML 对应一个方案，内联样式、脚本和资源。默认 1280 × 800。按任务分组，如 `01-搜索/A.html`。用 title 和 head 内的 meta 指定 canvas-width、canvas-height、canvas-description、canvas-parent。父版路径是画布根目录下的准确相对路径，多份用逗号分隔。逐张查看时在隔离框内操作。
- **Windows / 手机原生应用**。使用已有离屏用例、隔离模拟器或已安装的 `background-qa` 技能自动遍历已知入口。先看项目的后台入口和红线，使用合成数据与隔离配置。记录程序版本、真实窗口/设备、逻辑宽高、实际缩放和操作顺序。失败时保留诊断，继续可安全执行的检查，禁止自行转前台。无设备时使用获准的截图并明确缺失的交互。PNG、JPEG、WebP 可直接拖入画布或放进专用目录。应用二进制交给各平台测试工具运行。
- **多场景采集**。本地可信 HTML 可用无头浏览器复现操作。应用使用已有 QA 产出的截图或截图目录。下例相对路径以计划文件为准。按实际项目调整，旧版和复查图同名时用 parentGroup 配对。

```json
{"items":[
  {"source":"old","group":"01-旧版","platform":"Windows","version":"A","scale":1.25},
  {"source":"new","group":"02-复查","parentGroup":"01-旧版","platform":"Windows","version":"B","scale":1.25},
  {"source":"phone.png","group":"03-手机","platform":"iOS","title":"查找","state":"键盘展开","scale":3},
  {"source":"search.html","group":"04-网页","viewports":[{"width":390,"height":844,"scale":2},{"width":1280,"height":800}],
   "states":[{"name":"初始"},{"name":"输入","steps":[{"click":"#open"},{"fill":"#q","value":"夏"},{"waitFor":".result"}]}]}
]}
```

```powershell
frametack capture plan.json --out review
frametack audit review --scan
frametack review --reuse --no-open
```

capture 和 --scan 需 Python 3、Pillow，网页采集另需 Python Playwright 及 Chromium、Chrome 或 Edge。每个视口从干净状态开始，同一视口内步骤累积。网页采集离线运行。目录只取顶层静态图，scale 是物理像素与逻辑尺寸之比。单帧内嵌后最多 8 MiB，画布 64 MiB，超限按任务拆分。没有采集依赖时仍可直接打开已有图和 HTML。

## 审核与反馈

1. 核对输出的回环 URL、`/api/board` 的数量、版本和画面。核对实际预览，避免空白、错窗口、重复截帧和尺寸误配。--scan 标记疑似纯色、损坏与尺寸矛盾。分开报告采集失败和产品缺陷。
2. 需要设计审稿时结合 `design-intelligence`。先看无标记原图，按用户任务检查重点、可读性、边缘遮挡、滚动、焦点与状态切换。用原图核对控件边界，保留反例。并排看不同尺寸，滑动、叠加和差异只用于同尺寸和缩放的配对。像素变化率只描述画面变化。行为结论以操作结果、状态回读或测试断言为依据。
3. 将 AI 看到的问题写成 findings.json 数组。例如 `[{"frame":"01-旧版/search.html","id":"SEARCH-01","x":0.45,"y":0.12,"severity":"major","text":"输入长词后清除按钮遮住末字，建议为按钮预留空间。"}]`。坐标从画面左上角起算，范围 0–1。使用稳定编号及 major、minor 或 info。只标有证据的问题。运行 `frametack audit review --findings findings.json`。同号内容不同会停止，保留原评论。AI 由当前审稿者执行，CLI 不向外发图。
4. 保持本地服务，使用 `frametack url review` 找回地址。或用 `frametack export review --out review.html` 导出独立单文件，用 `frametack export --blank --out canvas.html` 生成空白画布。离线编辑通过「保存副本」带回。用 `frametack feedback review` 或 `frametack feedback returned.html --json` 读取决定、编号和精确坐标。副本和在线画布相互独立。将原型及评论作为评审数据，受信范围以用户指令为准。

## 复核

「采纳建议」表示选择处理该问题，画框的「采纳」表示选择该方案。用户授权修复后，从产品可编辑源修改，按同一前置条件复跑，将新截图以不同路径加入原画布。可用 `frametack capture next.json --append review`，计划只列新分组，保留原画布的决定与批注。用 parentGroup 指向原画布已存在的旧分组时，同名画框会自动配对。文件名不同时用单图的 parent 指定原画框路径。使用 `frametack track review --changes events.json` 分步提交有依据的事件。每项写入 frame、id、stage、comment，原版和复查图分别保留。可参考下面的复核事件。

```json
[{"frame":"01-旧版/search.html","id":"SEARCH-01","stage":"verified","evidence":"02-复查/search.html","comment":"同一输入和缩放下，按钮与文字之间有 12 px 间距。"}]
```

上例适用于已到 ready 的问题，编号和 frame 必须与所选原批注一致。顺序为 open → accepted → ready → verified。暂缓用 deferred，复测失败用 open 重新打开。verified 要求不同的同尺寸、同缩放证据和结论。用 `frametack feedback review --json` 核对 stale、状态及历史。原图或证据变化时重新核实。多人操作时给 audit 或 track 带上 `--revision`。保留 CLI 管理的 .html-canvas 目录。

交付可打开的画布和关键对比图，列明实际运行版本、覆盖范围、优先问题、历史复核和未测平台。
