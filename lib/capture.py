"""Read a local capture plan, emit one JSON object per verified image on stdout."""
import base64
import io
import json
import os
from pathlib import Path
import sys

try:
    from PIL import Image
except ImportError:
    sys.exit("截图校验需要 Python Pillow。")

FORMATS = {".png": "PNG", ".jpg": "JPEG", ".jpeg": "JPEG", ".webp": "WEBP"}
COMMON = "source group name title platform version state description parent parentGroup scale"
MAX_PIXELS = 24_000_000
MIB = 1024 * 1024


def check(ok, error):
    if not ok:
        raise ValueError(error)


def fields(obj, allowed):
    check(isinstance(obj, dict), "计划与子项必须是 JSON 对象")
    extra = obj.keys() - set(allowed.split())
    check(not extra, "不支持的字段 " + ", ".join(sorted(extra)))


def text(value, key):
    check(isinstance(value, str) and 0 < len(value.strip()) <= 2000, "无效或缺少字段 " + key)
    return value


def scale_of(item, default=1):
    scale = item.get("scale", default)
    check(type(scale) in (int, float) and 0.25 <= scale <= 8, "scale 应在 0.25 到 8 之间")
    return scale


def local(base, name):
    name = text(name, "source")
    path = Path(name)
    check(not name.startswith(("//", "\\\\")) and ":" not in name[len(path.drive):], "仅支持本地路径")
    path = Path(os.path.abspath(base / path))
    for part in (*reversed(path.parents), path):
        check(not part.is_symlink() and not getattr(part, "is_junction", lambda: False)(), "请直接指定本地原文件")
    return path


def read(path, limit=8 * MIB):
    check(path.is_file() and path.stat().st_size <= limit, f"文件缺失或过大 {path.name}")
    return path.read_bytes()


def frame(item, name, raw, fmt, scale, state, platform):
    check(len(raw) <= 6 * MIB, f"{name} 内联后将超出 8 MiB")
    with Image.open(io.BytesIO(raw), formats=[fmt]) as img:
        width, height = img.size
        check(width * height <= MAX_PIXELS, f"{name} 超过 2400 万像素")
        check(not getattr(img, "is_animated", False), "请先指定一张静态截图")
        check(img.getexif().get(274, 1) == 1, "带旋转标记的图片请先导出为屏幕方向")
        img.load()
    parent = item.get("parent", "")
    if "parentGroup" in item:
        parent = item["parentGroup"] + "/" + name + ".html"
    return dict(name=name, group=item.get("group", ""), width=width, height=height, scale=scale,
                title=item.get("title", name), platform=item.get("platform", platform),
                version=item.get("version", ""), state=state, parent=parent,
                description=item.get("description", ""),
                dataURL=f"data:image/{fmt.lower()};base64," + base64.b64encode(raw).decode("ascii"))


def screenshots(item, path):
    if path.is_dir():
        check(not {"name", "parent"}.intersection(item), "目录请使用 parentGroup，单张截图可用 name 和 parent")
        files = sorted(p for p in path.iterdir() if not p.name.startswith(".") and p.suffix.lower() in FORMATS)
        check(0 < len(files) <= 256, "目录需包含 1 到 256 张顶层截图")
    else:
        files = [path]
    for file in files:
        fmt = FORMATS.get(file.suffix.lower())
        check(fmt and not file.is_symlink(), f"请指定 PNG、JPEG、WebP 或单文件 HTML，不能使用链接 {file.name}")
        yield frame(item, item.get("name", file.stem), read(file), fmt, scale_of(item),
                    item.get("state", file.stem), "Screenshot")


def step(page, action):
    check(isinstance(action, dict), "无效的步骤")
    if action.keys() == {"click"}:
        page.locator(text(action["click"], "click")).click()
    elif action.keys() == {"fill", "value"} and isinstance(action["value"], str):
        page.locator(text(action["fill"], "fill")).fill(action["value"])
    elif action.keys() == {"waitFor"}:
        page.locator(text(action["waitFor"], "waitFor")).wait_for(state="visible")
    else:
        raise ValueError("步骤仅支持 click、fill + value 和 waitFor")


def launch(chromium):
    for channel in (None, "chrome", "msedge"):
        try:
            return chromium.launch(channel=channel, headless=True, chromium_sandbox=True,
                                   args=["--mute-audio", "--host-resolver-rules=MAP * ~NOTFOUND",
                                         "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"])
        except Exception as exc:
            last_error = exc
    raise RuntimeError("请检查本机 Playwright Chromium、Chrome 或 Edge 无头浏览器。") from last_error


def web(item, path):
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        sys.exit("网页采集需要 Python Playwright 和本机 Chromium、Chrome 或 Edge。")
    html = read(path).decode("utf-8-sig")
    views = item.get("viewports", [{"width": 1280, "height": 800}])
    states = item.get("states", [{"name": item.get("state", "initial")}])
    check(isinstance(views, list) and isinstance(states, list) and 1 <= len(views)*len(states) <= 256,
          "viewports 与 states 需为非空数组，总计不超过 256 帧")
    with sync_playwright() as pw:
        browser = launch(pw.chromium)
        for view in views:
            fields(view, "width height scale")
            width, height = view.get("width"), view.get("height")
            scale = scale_of(view, scale_of(item))
            check(all(type(n) is int and 100 <= n <= 4096 for n in (width, height))
                  and width*height*scale**2 <= MAX_PIXELS, "视口宽高应在 100 到 4096 之间，物理像素不超过 2400 万")
            # Opaque about:blank instead of file://. No profile, loopback requests,
            # service workers, downloads, external navigations or WebSockets.
            ctx = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=scale,
                                      offline=True, service_workers="block", accept_downloads=False)
            blocked = []
            def deny(route):
                blocked.append(True)
                route.abort()
            ctx.route("**/*", deny)
            ctx.route_web_socket("**/*", lambda ws: ws.close())
            page = ctx.new_page()
            ctx.on("page", lambda popup: popup.close())
            page.set_default_timeout(5000)
            page.set_content(html, wait_until="load")
            for state in states:
                fields(state, "name steps")
                label = text(state.get("name"), "states.name")
                steps = state.get("steps", [])
                check(isinstance(steps, list) and len(steps) <= 100, "steps 需为数组，每个状态最多 100 步")
                for action in steps:
                    step(page, action)
                raw = page.screenshot(animations="disabled", scale="device")
                check(not blocked and page.url.split("#")[0] == "about:blank",
                      "网页依赖外部请求或跳转，请改用自包含的本地 HTML")
                name = f"{item.get('name', path.stem)}-{width}x{height}@{scale:g}x-{label}"
                yield frame(item, name, raw, "PNG", scale, label, "Web")
            ctx.close()
        browser.close()


def main(path):
    plan = json.loads(read(path, MIB).decode("utf-8-sig"))
    fields(plan, "items")
    items = plan.get("items")
    check(isinstance(items, list) and 1 <= len(items) <= 256, "计划需包含 items 数组，1 到 256 项")
    count = size = 0
    for item in items:
        fields(item, COMMON + " viewports states")
        for key in item.keys() - {"viewports", "states", "scale"}:
            text(item[key], key)
        check(not ("parent" in item and "parentGroup" in item), "parent 和 parentGroup 只能选一项")
        group = item.get("group", "")
        check(group not in {"node_modules", "dist", "build", "out", "target", "vendor", "coverage", "__pycache__"},
              "请勿使用画布会跳过的分组名 " + group)
        source = local(path.parent, item.get("source"))
        is_web = source.suffix.lower() in (".html", ".htm") and not source.is_dir()
        if not is_web:
            fields(item, COMMON)
        for result in (web if is_web else screenshots)(item, source):
            count += 1
            line = json.dumps(result, ensure_ascii=False)
            size += len(line.encode("utf-8"))
            check(count <= 256 and size <= 64 * MIB, "超过 256 帧或 64 MiB，请分批采集")
            print(line)


if __name__ == "__main__":
    try:
        main(local(Path.cwd(), sys.argv[1]))
    except Exception as exc:
        sys.exit(f"采集失败 · {exc}")
