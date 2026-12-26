"""Triage screenshot evidence offline. Read an array of image frames on stdin."""
import base64
import io
import json
import re
import sys

try:
    from PIL import Image
except ImportError:
    sys.exit("自动筛查需要 Python Pillow。")

MIB = 1024 * 1024
# Only accept the local, inline raster format used by imageHTML. Never follow
# a URL or pass any user-supplied path to the decoder.
DATA = re.compile(r"""<img\b[^>]{0,16384}?\ssrc=["']data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})["']""", re.I)


def decode(html):
    match = DATA.search(html) if len(html) <= 8 * MIB else None
    if not match:
        raise ValueError("内联图片缺失或过大")
    raw = base64.b64decode(match[2], validate=True)
    with Image.open(io.BytesIO(raw), formats=[match[1].upper()]) as image:
        w, h = image.size
        if max(w, h) > 16384 or w * h > 24_000_000 or getattr(image, "is_animated", False):
            raise ValueError("不是受支持的静态截图")
        if image.getexif().get(274, 1) in (5, 6, 7, 8):
            w, h = h, w
        image.load()
        image.thumbnail((720, 720), Image.Resampling.BOX)
        sample = image.convert("RGBA")
        white = Image.new("RGB", sample.size, "white")
        white.paste(sample, mask=sample.getchannel("A"))
        # Flag low variation in all channels. A sparse document may be valid.
        flat = all(high - low <= 2 for low, high in white.getextrema())
        return w, h, flat


def inspect_frame(frame):
    if (not isinstance(frame, dict) or not isinstance(frame.get("id"), str)
            or not frame["id"].strip() or not isinstance(frame.get("html"), str)):
        raise ValueError("画框需要有效的 id 和 html。")
    found = []

    def flag(code, text):
        found.append(dict(frame=frame["id"], id="auto-" + code, x=0.5, y=0.5,
                          severity="major", text="待人工复核 · " + text))

    try:
        w, h, flat = decode(frame["html"])
    except (ValueError, OSError, SyntaxError, Image.DecompressionBombError):
        flag("damaged", "无法解码为受支持的静态截图，可能缺失、损坏或超限。请核对原文件并重新采集。")
        return found
    if flat:
        flag("blank", "白底预览采样接近纯色，可能为空白截图。请核对窗口、正文与采集时机。")
    width, height, scale = frame.get("width"), frame.get("height"), frame.get("scale", 1)
    if (any(type(n) is not int or not 1 <= n <= 16384 for n in (width, height))
            or type(scale) not in (int, float) or not 0.25 <= scale <= 8):
        flag("size", "逻辑尺寸或缩放信息无效，请核对视口记录。")
    else:
        # imageHTML rounds logical dimensions. Other producers may instead
        # round the physical capture to whole pixels.
        tolerance = max(0.5, scale / 2) + 1e-7
        if abs(w - width * scale) > tolerance or abs(h - height * scale) > tolerance:
            flag("size", f"原图 {w} × {h} 像素与逻辑尺寸 {width} × {height} 及 {scale:g} 倍缩放不符。请核对裁剪和缩放记录。")
    return found


def main():
    data = sys.stdin.buffer.read(96 * MIB + 1)
    if len(data) > 96 * MIB:
        raise ValueError("截图数据超过 96 MiB，请分批筛查。")
    frames = json.loads(data.decode("utf-8"))
    if not isinstance(frames, list):
        raise ValueError("请提供画框 JSON 数组。")
    results = [item for frame in frames for item in inspect_frame(frame)]
    print(json.dumps(results, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except ValueError as error:
        sys.exit(f"筛查输入无效。{error}")
