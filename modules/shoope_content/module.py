"""Modul Shopee Threads: ambil media dari link Shopee dan siapkan konten + caption untuk Threads."""

from __future__ import annotations

import shutil
import subprocess
import threading
import urllib.request
from pathlib import Path
from typing import Any

from core.job_queue import Job

_PROFILE_LOCK = threading.Lock()

NAME = "Shopee Content"
DESCRIPTION = "Ambil foto/video dari link Shopee dan buat konten + caption siap upload ke Threads."

INPUT_SCHEMA = [
    {
        "name": "shopee_url",
        "label": "Link Produk / Affiliate Shopee",
        "type": "text",
        "required": True,
        "default": "",
        "placeholder": "https://s.shopee.co.id/...",
    },
    {
        "name": "custom_note",
        "label": "Catatan / Hook Tambahan (Opsional)",
        "type": "textarea",
        "required": False,
        "default": "",
        "placeholder": "Misal: lagi promo, kualitas bagus, cocok buat sehari-hari...",
    },
]


def _scrape_shopee_media(url: str, chrome_profile: str = "") -> dict[str, Any]:
    """Buka link Shopee via Playwright untuk mengambil judul, gambar, dan video produk."""
    from playwright.sync_api import sync_playwright

    with _PROFILE_LOCK, sync_playwright() as p:
        ua = (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        )
        launch_args = ["--disable-blink-features=AutomationControlled", "--window-position=-2400,-2400"]
        if chrome_profile:
            context = p.chromium.launch_persistent_context(
                user_data_dir=chrome_profile,
                channel="chrome",
                headless=False,
                user_agent=ua,
                args=launch_args,
            )
            page = context.pages[0] if context.pages else context.new_page()
        else:
            browser = p.chromium.launch(headless=True, args=launch_args)
            context = browser.new_context(user_agent=ua, viewport={"width": 1280, "height": 800})
            page = context.new_page()

        try:
            page.goto(url, wait_until="domcontentloaded", timeout=45000)
            try:
                page.wait_for_load_state("load", timeout=15000)
            except Exception:
                pass
            page.wait_for_timeout(4000)

            current_url = page.url.lower()
            if "login" in current_url or "verify" in current_url or "captcha" in current_url:
                raise RuntimeError(
                    "Shopee meminta login atau verifikasi CAPTCHA. "
                    "Isi 'Path Chrome User Data' dengan profile Chrome yang sudah login Shopee."
                )

            js_extract = """() => {
                    const ogTitle = document.querySelector('meta[property="og:title"]')?.content || "";
                    const h1 = document.querySelector("h1")?.innerText || "";
                    const title = (h1 || ogTitle || document.title || "").trim();

                    const ogImg = document.querySelector('meta[property="og:image"]')?.content || "";
                    const imgs = Array.from(document.querySelectorAll("img"))
                        .filter(img => {
                            const rect = img.getBoundingClientRect();
                            if (rect.top > 850 || rect.left > 650 || rect.width < 60 || rect.height < 60) return false;
                            if (img.closest('[class*="rating"], [class*="review"], [class*="comment"]')) return false;
                            return true;
                        })
                        .map(img => (img.src || img.getAttribute("data-src") || "").replace(/_tn(?=\.[a-z]+$|$)/i, ""))
                        .filter(src => src.startsWith("http") && (src.includes("susercontent") || src.includes("shopee")));

                    const uniqueImgs = Array.from(new Set([ogImg, ...imgs].filter(Boolean)));
                    const videoSrc = document.querySelector("video")?.src
                        || document.querySelector("video source")?.src
                        || "";

                    return { title, images: uniqueImgs, video: videoSrc };
                }"""
            try:
                data = page.evaluate(js_extract)
            except Exception:
                page.wait_for_timeout(3000)
                data = page.evaluate(js_extract)
            return data
        finally:
            context.close()


def _download_file(url: str, dest: Path) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        ctype = (resp.headers.get("Content-Type") or "").lower()
        if ctype and not (ctype.startswith("image/") or ctype.startswith("video/") or ctype == "application/octet-stream"):
            raise ValueError(f"Bukan file media: {ctype}")
        with dest.open("wb") as f:
            shutil.copyfileobj(resp, f)


def _build_slideshow_video(image_paths: list[Path], output_path: Path) -> None:
    """Gabungkan gambar produk menjadi video vertikal 9:16 menggunakan ffmpeg."""
    list_file = output_path.parent / "images.txt"
    lines = []
    for img in image_paths:
        safe_path = str(img).replace("\\", "/")
        lines.append(f"file '{safe_path}'")
        lines.append("duration 2.5")
    if image_paths:
        safe_last = str(image_paths[-1]).replace("\\", "/")
        lines.append(f"file '{safe_last}'")
    list_file.write_text("\n".join(lines), encoding="utf-8")

    cmd = [
        "ffmpeg",
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        str(list_file),
        "-vf",
        "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black,format=yuv420p",
        "-r",
        "30",
        "-c:v",
        "libx264",
        str(output_path),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)


def _build_caption_and_community(title: str, custom_note: str) -> tuple[str, str]:
    clean_title = title.replace(" | Shopee Indonesia", "").strip() or "barang ini"
    try:
        import json as _json
        import random as _random
        from core.llm_helper import get_llm_client

        client, model = get_llm_client()
        angles = [
            "cerita pengalaman pribadi baru nemu barang ini",
            "review jujur kelebihan barang ini buat sehari-hari",
            "curhat masalah yg akhirnya beres gara-gara barang ini",
            "rekomendasi santai buat yg lagi nyari barang serupa",
        ]
        angle = _random.choice(angles)
        prompt = (
            "Kamu adalah kreator konten affiliate Shopee yang jago bikin hook di Threads, Instagram, dan Facebook dalam bahasa Indonesia santai.\n\n"
            f"Data produk:\n- Nama produk: {clean_title}\n- Info tambahan: {custom_note or '-'}\n- Sudut pandang: {angle}\n\n"
            "Gaya bebas: boleh lucu, nyeleneh, berani, kontroversial ringan, dramatis, POV/relatable, pertanyaan debat, atau penuh rasa penasaran. "
            "JANGAN nulis seperti iklan. Tulis seperti orang ngobrol atau curhat.\n\n"
            "Buat 5 variasi hook berbeda (masalah, plot twist, POV, pertanyaan debat, fakta/rasa penasaran), masing-masing berisi:\n"
            "1. Teks hook gambar slide 1 (maks 8 kata, menohok).\n"
            "2. Caption pendek (2-3 kalimat, maks 500 karakter, tanpa hashtag/link).\n\n"
            "BATAS:\n"
            "- Hook wajib nyambung ke produk, jangan mengarang fitur/angka/diskon.\n"
            "- Jangan mengaku sudah memakai/membeli produk (jika menyebut pengalaman, atribusikan ke pembeli di ulasan).\n"
            "- Jangan menjelekkan merek lain secara spesifik.\n\n"
            'Pilih 1 variasi yang paling kuat untuk caption, dan sertakan 4 varian teks hook gambar slide 1 (masing-masing maks 8 kata) dalam format JSON: '
            '{"caption": "caption variasi terkuat", "community": "nama topik cocok", "variants": [{"type": "Masalah", "text": "..."}, {"type": "Angka", "text": "..."}, {"type": "Penasaran", "text": "..."}, {"type": "Perbandingan", "text": "..."}]}'
        )
        resp = client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.95,
        )
        raw = (resp.choices[0].message.content or "").strip()
        if raw.startswith("```"):
            raw = raw.split("\n", 1)[-1].rsplit("```", 1)[0].strip()
        parsed = _json.loads(raw)
        cap = str(parsed.get("caption") or "").strip()
        comm = str(parsed.get("community") or "").strip()
        raw_vars = parsed.get("variants") or []
        variants = [
            {"type": str(v.get("type") or "Varian").strip(), "text": str(v.get("text") or "").strip()}
            for v in raw_vars
            if isinstance(v, dict) and str(v.get("text") or "").strip()
        ][:5]
        if cap:
            return cap, comm, variants
    except Exception as exc:
        print(f"[Shopee Caption LLM] Error: {exc}")

    import random as _random
    short_name = clean_title.split("|")[0].split("-")[0].strip()[:50].lower()
    note_part = f"{custom_note.strip()} " if custom_note else ""
    templates = [
        f"masih sering ribet pas butuh {short_name}? banyak yg di ulasan bilang ini ngebantu bgt buat dipake harian\n\n{note_part}cek aja detailnya, lumayan buat stok sebelum kehabisan",
        f"awalnya kirain {short_name} cuma gimmick doang, ternyata di ulasan banyak yg cocok sama kualitasnya\n\n{note_part}modelnya simpel tapi fungsional buat kebutuhan sehari-hari",
        f"kalo lagi nyari {short_name} yg praktis dan ga ribet, ini salah satu yg sering direkomendasiin pembeli\n\n{note_part}banyak yg bilang worth it dibanding harganya",
    ]
    fallback_variants = [
        {"type": "Masalah", "text": "Masih sering ribet sama masalah ini?"},
        {"type": "Angka", "text": "Banyak pembeli kasih rating tinggi"},
        {"type": "Penasaran", "text": "Awalnya kirain gimmick, ternyata kepake banget"},
        {"type": "Perbandingan", "text": "Lebih praktis dibanding model biasa"},
    ]
    return _random.choice(templates), "Rekomendasi Produk", fallback_variants


def run(input_data: dict[str, Any], job: Job) -> dict[str, Any]:
    shopee_url = str(input_data.get("shopee_url") or "").strip()
    default_profile = str(Path(__file__).resolve().parent.parent.parent / "data" / "shopee_chrome_profile")
    chrome_profile = str(input_data.get("chrome_profile") or default_profile).strip()
    custom_note = str(input_data.get("custom_note") or "").strip()

    if not shopee_url:
        raise ValueError("Link Shopee wajib diisi.")

    job.update(15, "Membuka link Shopee dan mengambil media...")
    scraped = _scrape_shopee_media(shopee_url, chrome_profile=chrome_profile)

    title = scraped.get("title") or "Produk Shopee"
    images = scraped.get("images") or []
    video_url = scraped.get("video") or ""

    if not images and not video_url:
        raise RuntimeError("Tidak ditemukan foto atau video produk dari halaman Shopee tersebut.")

    job.update(55, "Mengunduh media produk...")
    caption, community, hook_variants = _build_caption_and_community(title, custom_note)
    default_hook = hook_variants[0]["text"] if hook_variants else ""
    results: list[dict[str, Any]] = []

    if video_url:
        out_video = job.output_dir / "product_video.mp4"
        try:
            _download_file(video_url, out_video)
            results.append(
                {
                    "filename": out_video.name,
                    "url": f"/outputs/{job.id}/{out_video.name}",
                    "source_url": video_url,
                    "title": title,
                    "caption": caption,
                    "hashtags": f"Community: {community}" if community else "",
                    "hook_text": default_hook,
                    "hook_variants": hook_variants,
                }
            )
        except Exception:
            pass

    for idx, img_url in enumerate(images, start=1):
        img_path = job.output_dir / f"img_{idx}.jpg"
        try:
            _download_file(img_url, img_path)
            if img_path.stat().st_size < 5000:
                img_path.unlink(missing_ok=True)
                continue
            results.append(
                {
                    "filename": img_path.name,
                    "url": f"/outputs/{job.id}/{img_path.name}",
                    "source_url": img_url,
                    "title": title,
                    "caption": caption,
                    "hashtags": f"Community: {community}" if community else "",
                    "hook_text": default_hook,
                    "hook_variants": hook_variants,
                }
            )
        except Exception:
            continue

    if not results:
        raise RuntimeError("Gagal mengunduh foto maupun video produk.")

    gallery = [r["url"] for r in results]
    source_gallery = [r["source_url"] for r in results if r.get("source_url")]
    first = results[0]
    first["gallery"] = gallery
    first["source_gallery"] = source_gallery
    first["shopee_url"] = shopee_url

    webhook_file = Path(__file__).resolve().parent.parent.parent / "credentials" / "sheets_webhook.txt"
    if webhook_file.exists():
        webhook_url = webhook_file.read_text(encoding="utf-8").strip()
        if webhook_url:
            try:
                import json as _json
                data = _json.dumps({"url": shopee_url}).encode("utf-8")
                req = urllib.request.Request(webhook_url, data=data, headers={"Content-Type": "application/json"}, method="POST")
                urllib.request.urlopen(req, timeout=10).read()
            except Exception:
                pass

    job.update(100, "Selesai!")
    return {"videos": [first]}
