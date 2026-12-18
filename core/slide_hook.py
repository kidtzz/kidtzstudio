"""Generator slide hook 4:5 (1080x1350) dari foto produk asli Shopee."""

from __future__ import annotations

import textwrap
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

STYLE_PRESETS: dict[str, dict[str, tuple[int, int, int]]] = {
    "warm_cream": {
        "bg_top": (248, 243, 236),
        "bg_bottom": (235, 224, 210),
        "text": (24, 24, 27),
        "accent": (180, 83, 9),
    },
    "dark_navy": {
        "bg_top": (15, 23, 42),
        "bg_bottom": (30, 41, 59),
        "text": (248, 250, 252),
        "accent": (56, 189, 248),
    },
    "sage_green": {
        "bg_top": (236, 244, 239),
        "bg_bottom": (214, 230, 220),
        "text": (20, 40, 29),
        "accent": (21, 128, 61),
    },
    "terracotta": {
        "bg_top": (253, 237, 232),
        "bg_bottom": (245, 214, 204),
        "text": (67, 20, 7),
        "accent": (194, 65, 12),
    },
}


def _load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        r"C:\Windows\Fonts\arialbd.ttf",
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\calibrib.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                continue
    return ImageFont.load_default()


def build_hook_slide(
    src_image_path: Path,
    output_path: Path,
    hook_text: str,
    style: str = "warm_cream",
) -> Path:
    """Buat slide hook 4:5 (1080x1350) dengan foto produk asli & teks hook di atas."""
    preset = STYLE_PRESETS.get(style, STYLE_PRESETS["warm_cream"])
    W, H = 1080, 1350

    canvas = Image.new("RGB", (W, H), preset["bg_top"])
    draw = ImageDraw.Draw(canvas)
    r1, g1, b1 = preset["bg_top"]
    r2, g2, b2 = preset["bg_bottom"]
    for y in range(H):
        t = y / (H - 1)
        draw.line(
            [(0, y), (W, y)],
            fill=(int(r1 + (r2 - r1) * t), int(g1 + (g2 - g1) * t), int(b1 + (b2 - b1) * t)),
        )

    words = (hook_text or "").strip().split()[:8]
    clean_hook = " ".join(words) or "Cek detail produknya"
    font = _load_font(62)
    lines = textwrap.wrap(clean_hook, width=18)[:3]

    y_text = 70
    for line in lines:
        bbox = draw.textbbox((0, 0), line, font=font)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
        draw.text(((W - tw) // 2, y_text), line, font=font, fill=preset["text"])
        y_text += th + 18

    img_top = max(y_text + 36, 320)
    max_w = W - 120
    max_h = H - img_top - 60

    with Image.open(src_image_path) as prod:
        prod = prod.convert("RGB")
        pw, ph = prod.size
        scale = min(max_w / pw, max_h / ph)
        if pw < 500 or ph < 500:
            scale = min(scale, 1.2)
        nw, nh = max(1, int(pw * scale)), max(1, int(ph * scale))
        prod_resized = prod.resize((nw, nh), Image.Resampling.LANCZOS)

        px = (W - nw) // 2
        py = img_top + (max_h - nh) // 2
        canvas.paste(prod_resized, (px, py))

    canvas.save(output_path, format="JPEG", quality=92)
    return output_path
