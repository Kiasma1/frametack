# ![FrameTack](banner.png)

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md" lang="zh-CN">简体中文</a></p>

**Pin a comment to the exact spot on a screen. Compare the next version and keep the evidence with the fix.**

FrameTack is a local review board for interactive HTML prototypes and screenshots. Explore a design in the browser, compare two builds with a slider or pixel diff, and hand someone a single HTML file they can annotate offline. A coding agent can read the returned decisions and coordinates as JSON.

[Try the demo](#try-the-demo) · [Review a folder](#review-a-folder) · [Compare two builds](#compare-two-builds) · [Agent workflows](#agent-workflows) · [File format](docs/format.md)

## Try the demo

With **Node.js 22 or later** and npm, install from this GitHub repository.

```sh
npm install -g https://github.com/Kiasma1/frametack/archive/refs/heads/main.tar.gz
frametack --demo
```

The demo opens a temporary journal project. Double-click a search design, try the input, then press Esc to return to the board. Pin a note or pick a design. The interface and sample content are in Simplified Chinese.

![A live board with 14 journal designs, connected variations, pinned notes and a final screen](docs/board.png)

## Review a folder

Put self-contained UTF-8 HTML files, PNG, JPEG or WebP images in a dedicated folder. Subfolders group the screens. The following commands use a folder named `screens`.

```sh
frametack screens --reuse --no-open
```

Open the printed loopback URL. Keep that terminal running. In another terminal, export a copy or read the current feedback.

```sh
frametack url screens
frametack feedback screens --json
frametack export screens --out review.html
```

Send `review.html` to your reviewer. They can open it without installing FrameTack, add comments, and use **保存副本** to return a new file. If they name it `returned.html`, read it with `frametack feedback returned.html --json`. Offline edits stay in the returned file until you act on them. For a board that starts empty, use `frametack export --blank --out blank.html`.

The local server listens on `127.0.0.1`. Reviews retain the original file paths as frame IDs and store decisions in `.html-canvas/` for compatibility. Keep that directory with the board. Check exported files for private content before sharing. Only open trusted prototypes in a browser, as they can run scripts. The feedback command reads the embedded data without running those scripts.

## Compare two builds

Viewing and exporting existing files only needs Node.js. For `capture` and `audit --scan`, install Pillow in an active Python 3 environment. To replay offline web pages, also install Python Playwright and a browser.

```sh
python -m pip install Pillow
python -m pip install playwright
python -m playwright install chromium
```

Save this as `plan.json` next to two screenshot folders. A file named `search.png` in each folder becomes a linked pair. Adjust the platform and scale to match your device.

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

Use a fresh output directory. For an existing board, list only the new group in a second plan and use `frametack capture next.json --append comparison`. Compare matching dimensions and scale. A pixel diff shows what changed. Check the actual interaction before marking a fix verified.

## Agent workflows

[App UI Review](https://github.com/Kiasma1/app-ui-review) plans coverage, collects test evidence and builds the report. FrameTack supplies its review board and CLI. The optional [FrameTack skill](skills/frametack/SKILL.md) provides review instructions. Copy the whole `skills/frametack` folder into your agent's skills directory to use it.

| Task | Command or input |
| --- | --- |
| Capture an offline HTML page in multiple states | Add `viewports` and `states` to the [capture plan](skills/frametack/SKILL.md) |
| Bring in Windows, Android or iOS screens | Supply screenshots from your device or test runner |
| Pin reviewed findings | `frametack audit comparison --findings findings.json` |
| Accept, retest, verify or reopen an issue | `frametack track comparison --changes events.json` |
| Read decisions, comments and evidence | `frametack feedback comparison --json` |

For example, save this array as `findings.json` for the search screen above. Coordinates run from 0 to 1 from the top left. The reviewer supplies the findings. FrameTack does not send screenshots to an AI service.

```json
[{"frame":"Before/search.html","id":"SEARCH-01","x":0.86,"y":0.12,"severity":"major","text":"The clear button covers the last character in a long query."}]
```

Follow an issue from `open` to `accepted`, `ready`, then `verified`. Verification requires a different evidence frame with matching dimensions and scale. Replacing the original or its evidence can make a decision stale. See the [workflow guide](skills/frametack/SKILL.md) and [format reference](docs/format.md).

## Development and credits

From a checkout, run `node bin/frametack.mjs --demo` to try the board. Run `npm ci`, `npm test` and `npm run test:browser` for the test suites. The browser suite uses Chrome. Set `FRAMETACK_WEB_TEST=1` to include the Python web capture test.

FrameTack builds on [HTML Canvas by tt-a1i](https://github.com/tt-a1i/html-canvas) under the [MIT license](LICENSE). This edition adds screenshot capture, multi-state web replay, comparison tools and evidence-linked issue tracking. The fictional journal includes four AI-generated landscapes. The banner was generated for FrameTack.
