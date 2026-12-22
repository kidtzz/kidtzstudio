"""FastAPI entrypoint for VidForge."""

from __future__ import annotations

import io
import json
import os
import uuid
import zipfile
from pathlib import Path
from typing import Any

from dotenv import set_key
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from core.config import BASE_DIR, CREDENTIALS_DIR, settings
from core.job_queue import job_queue
from core.module_loader import load_modules
from core.scheduler import auto_scheduler

app = FastAPI(title="VidForge", version="0.1.0")
auto_scheduler.start()

MODULES = load_modules()

STATIC_DIR = BASE_DIR / "static"
STATIC_DIR.mkdir(parents=True, exist_ok=True)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
app.mount("/outputs", StaticFiles(directory=str(settings.output_dir)), name="outputs")


class JobCreateRequest(BaseModel):
    module_id: str
    input_data: dict[str, Any] = {}


@app.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "modules_loaded": len(MODULES)}


@app.get("/api/modules")
def list_modules() -> list[dict[str, Any]]:
    return [mod.to_metadata() for mod in MODULES.values()]


@app.post("/api/cookies/upload")
async def upload_cookies(file: UploadFile = File(...)) -> dict[str, str]:
    dest = CREDENTIALS_DIR / "cookies.txt"
    dest.write_bytes(await file.read())
    return {"status": "saved", "path": str(dest)}


@app.post("/api/upload")
async def upload_files(files: list[UploadFile] = File(...)) -> dict[str, list[str]]:
    upload_dir = settings.output_dir / "_uploads" / uuid.uuid4().hex[:10]
    upload_dir.mkdir(parents=True, exist_ok=True)
    saved_paths: list[str] = []
    for f in files:
        if not f.filename:
            continue
        dest = upload_dir / Path(f.filename).name
        dest.write_bytes(await f.read())
        saved_paths.append(str(dest))
    return {"paths": saved_paths}


@app.post("/api/jobs")
def create_job(payload: JobCreateRequest) -> dict[str, Any]:
    mod = MODULES.get(payload.module_id)
    if not mod:
        raise HTTPException(
            status_code=404,
            detail=f"Modul '{payload.module_id}' tidak ditemukan.",
        )

    for field in mod.input_schema:
        if field.get("required") and not payload.input_data.get(field["name"]):
            raise HTTPException(
                status_code=422,
                detail=f"Field '{field.get('label', field['name'])}' wajib diisi.",
            )

    job = job_queue.submit(mod.id, payload.input_data, mod.run)
    return job.to_dict()


@app.get("/api/jobs")
def list_jobs() -> list[dict[str, Any]]:
    return job_queue.list_jobs()


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str) -> dict[str, Any]:
    job = job_queue.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job tidak ditemukan.")
    return job.to_dict()


@app.post("/api/jobs/{job_id}/cancel")
def cancel_job(job_id: str) -> dict[str, str]:
    if not job_queue.cancel(job_id):
        raise HTTPException(status_code=404, detail="Job tidak ditemukan.")
    return {"status": "cancelled", "id": job_id}


@app.delete("/api/jobs/{job_id}")
def delete_job(job_id: str) -> dict[str, str]:
    if not job_queue.delete(job_id):
        raise HTTPException(status_code=404, detail="Job tidak ditemukan.")
    return {"status": "deleted", "id": job_id}


@app.get("/api/jobs/{job_id}/download-zip")
def download_job_zip(job_id: str) -> StreamingResponse:
    job_dir = settings.output_dir / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail="Job tidak ditemukan.")
    files = list(job_dir.glob("*.mp4")) + list(job_dir.glob("*.jpg"))
    if not files:
        raise HTTPException(status_code=404, detail="Tidak ada file video untuk diunduh.")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for f in files:
            zf.write(f, arcname=f.name)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="vidforge_{job_id}.zip"'},
    )


@app.get("/api/settings")
def get_settings_api() -> dict[str, str]:
    return {
        "LLM_PROVIDER": os.getenv("LLM_PROVIDER", settings.llm_provider),
        "LLM_API_KEY": os.getenv("LLM_API_KEY", settings.llm_api_key),
        "LLM_BASE_URL": os.getenv("LLM_BASE_URL", settings.llm_base_url),
        "LLM_MODEL": os.getenv("LLM_MODEL", settings.llm_model),
        "TTS_PROVIDER": os.getenv("TTS_PROVIDER", settings.tts_provider),
        "TTS_API_KEY": os.getenv("TTS_API_KEY", settings.tts_api_key),
        "IMAGE_PROVIDER": os.getenv("IMAGE_PROVIDER", settings.image_provider),
        "IMAGE_API_KEY": os.getenv("IMAGE_API_KEY", settings.image_api_key),
        "FFMPEG_PATH": os.getenv("FFMPEG_PATH", settings.ffmpeg_path),
    }


@app.post("/api/settings")
def save_settings_api(payload: dict[str, str]) -> dict[str, str]:
    env_file = BASE_DIR / ".env"
    if not env_file.exists():
        env_file.write_text("", encoding="utf-8")
    allowed = {
        "LLM_PROVIDER",
        "LLM_API_KEY",
        "LLM_BASE_URL",
        "LLM_MODEL",
        "TTS_PROVIDER",
        "TTS_API_KEY",
        "IMAGE_PROVIDER",
        "IMAGE_API_KEY",
        "FFMPEG_PATH",
    }
    for k, v in payload.items():
        if k in allowed:
            set_key(str(env_file), k, str(v))
            os.environ[k] = str(v)
    return {"status": "saved"}


class RegenerateSceneRequest(BaseModel):
    scene_index: int


@app.post("/api/jobs/{job_id}/regenerate-scene")
def regenerate_job_scene(job_id: str, payload: RegenerateSceneRequest) -> dict[str, Any]:
    job_dir = settings.output_dir / job_id
    if not job_dir.exists():
        raise HTTPException(status_code=404, detail="Job tidak ditemukan.")
    from modules.ai_animation.module import regenerate_scene

    try:
        return regenerate_scene(job_dir, payload.scene_index)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class YouTubeUploadRequest(BaseModel):
    job_id: str
    filename: str
    title: str
    description: str = ""
    privacy_status: str = "private"
    account: str = "akun1"


@app.post("/api/youtube/upload")
def upload_to_youtube(payload: YouTubeUploadRequest) -> dict[str, Any]:
    from core.youtube_uploader import upload_short

    video_path = settings.output_dir / payload.job_id / payload.filename
    try:
        res = upload_short(
            video_path=video_path,
            title=payload.title,
            description=payload.description,
            privacy_status=payload.privacy_status,
            account=payload.account,
        )
        job = job_queue.get(payload.job_id)
        if job and job.result and isinstance(job.result.get("videos"), list):
            for v in job.result["videos"]:
                if v.get("filename") == payload.filename:
                    v["youtube_url"] = res["url"]
            job._persist()
        return res
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/schedule")
def get_schedule() -> dict[str, Any]:
    return auto_scheduler.load_config()


@app.post("/api/schedule")
def save_schedule(payload: dict[str, Any]) -> dict[str, Any]:
    cfg = auto_scheduler.load_config()
    cfg["enabled"] = bool(payload.get("enabled", cfg.get("enabled", False)))
    cfg["interval_hours"] = int(payload.get("interval_hours", cfg.get("interval_hours", 6)))
    if "channels" in payload:
        cfg["channels"] = payload["channels"]
    auto_scheduler.save_config(cfg)
    return cfg


@app.post("/api/schedule/run-now")
def run_schedule_now() -> dict[str, Any]:
    jobs = auto_scheduler.run_once()
    return {"started_jobs": jobs}


@app.post("/api/credentials/upload")
async def upload_credential_file(file: UploadFile = File(...)) -> dict[str, str]:
    fname = Path(file.filename or "").name
    allowed_prefixes = ("youtube_token", "tiktok_token", "facebook_pages", "instagram_accounts", "threads_accounts", "fb_user_token", "youtube_cookies")
    if not fname or not any(fname.startswith(p) for p in allowed_prefixes) or not fname.endswith((".json", ".txt")):
        raise HTTPException(status_code=400, detail="Nama file token tidak valid.")
    CREDENTIALS_DIR.mkdir(parents=True, exist_ok=True)
    content = await file.read()
    (CREDENTIALS_DIR / fname).write_bytes(content)
    return {"status": "ok", "filename": fname}


@app.get("/api/accounts")
def list_connected_accounts() -> dict[str, list[dict[str, str]]]:
    yt, tt = [], []
    for acc in ("akun1", "akun2", "akun3", "akun4", "akun5"):
        yt_tok = CREDENTIALS_DIR / (
            "youtube_token.json" if acc == "akun1" else f"youtube_token_{acc}.json"
        )
        if not yt_tok.exists():
            yt_tok = CREDENTIALS_DIR / f"youtube_token_{acc}.json"
        if yt_tok.exists():
            label = acc
            try:
                from google.oauth2.credentials import Credentials
                from googleapiclient.discovery import build

                creds = Credentials.from_authorized_user_file(str(yt_tok))
                if creds and creds.valid:
                    ch = build("youtube", "v3", credentials=creds).channels().list(part="snippet", mine=True).execute()
                    if ch.get("items"):
                        label = f"{acc} ({ch['items'][0]['snippet']['title']})"
            except Exception:
                pass
            yt.append({"id": acc, "label": label})

        tt_tok = CREDENTIALS_DIR / f"tiktok_token_{acc}.json"
        if tt_tok.exists() or (acc == "akun1" and (CREDENTIALS_DIR / "tiktok_token.json").exists()):
            tt.append({"id": acc, "label": acc})
    return {"youtube": yt, "tiktok": tt}


@app.get("/api/youtube/analytics")
def youtube_analytics(account: str = "akun1") -> dict[str, Any]:
    from core.youtube_uploader import get_youtube_analytics

    try:
        return get_youtube_analytics(account)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/tiktok/analytics")
def tiktok_analytics(account: str = "akun1") -> dict[str, Any]:
    from core.tiktok_uploader import get_tiktok_analytics

    try:
        return get_tiktok_analytics(account)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/tiktok/auth")
def tiktok_auth(account: str = "akun1") -> RedirectResponse:
    from core.tiktok_uploader import get_auth_url

    return RedirectResponse(get_auth_url(account))


@app.get("/api/tiktok/callback")
def tiktok_callback(code: str, state: str = "") -> HTMLResponse:
    from core.tiktok_uploader import exchange_code

    exchange_code(code, state)
    return HTMLResponse(
        "<h3>Login TikTok berhasil!</h3><p>Silakan tutup tab ini dan klik Upload ke TikTok lagi.</p>"
    )


class TikTokUploadRequest(BaseModel):
    job_id: str
    filename: str
    account: str = "akun1"


@app.post("/api/tiktok/upload")
def upload_to_tiktok(payload: TikTokUploadRequest) -> dict[str, Any]:
    from core.tiktok_uploader import upload_tiktok_inbox

    video_path = settings.output_dir / payload.job_id / payload.filename
    try:
        res = upload_tiktok_inbox(video_path, account=payload.account)
        job = job_queue.get(payload.job_id)
        if job and job.result and isinstance(job.result.get("videos"), list):
            for v in job.result["videos"]:
                if v.get("filename") == payload.filename:
                    v["tiktok_uploaded"] = True
            job._persist()
        return res
    except PermissionError:
        raise HTTPException(status_code=401, detail="TIKTOK_AUTH_REQUIRED")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class ThreadsUploadRequest(BaseModel):
    job_id: str
    filename: str
    account: str = "Valeriexxin"
    caption: str | None = None


@app.post("/api/affiliate/facebook/sync")
def sync_affiliate_fb_pages() -> dict[str, Any]:
    import json as _json
    import ssl as _ssl
    import urllib.request as _req

    _ssl_ctx = _ssl._create_unverified_context()

    tok_file = CREDENTIALS_DIR / "fb_user_token.txt"
    if not tok_file.exists():
        raise HTTPException(status_code=400, detail="fb_user_token.txt belum ada.")
    tok = tok_file.read_text(encoding="utf-8").strip()
    try:
        url = f"https://graph.facebook.com/v21.0/me/accounts?access_token={tok}"
        with _req.urlopen(url, timeout=15) as resp:
            data = _json.loads(resp.read().decode("utf-8"))
        pages = {
            p["name"]: {"page_id": p["id"], "token": p["access_token"]}
            for p in data.get("data", [])
            if p.get("name") and p.get("id") and p.get("access_token")
        }
        (CREDENTIALS_DIR / "facebook_pages.json").write_text(_json.dumps(pages, indent=2), encoding="utf-8")
        return {"ok": True, "pages": list(pages.keys())}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/affiliate/facebook/stats")
def get_affiliate_fb_stats() -> dict[str, Any]:
    import json as _json
    import ssl as _ssl
    import urllib.request as _req

    _ssl_ctx = _ssl._create_unverified_context()

    fb_file = CREDENTIALS_DIR / "facebook_pages.json"
    if not fb_file.exists():
        return {"pages": []}
    pages = _json.loads(fb_file.read_text(encoding="utf-8"))
    results = []
    for name, info in pages.items():
        pid = info.get("page_id", "")
        tok = info.get("token", "")
        try:
            url = f"https://graph.facebook.com/v21.0/{pid}?fields=id,name,followers_count,fan_count&access_token={tok}"
            with _req.urlopen(url, timeout=15, context=_ssl_ctx) as resp:
                data = _json.loads(resp.read().decode("utf-8"))
            try:
                p_url = f"https://graph.facebook.com/v21.0/{pid}/posts?fields=id&limit=100&access_token={tok}"
                with _req.urlopen(p_url, timeout=15, context=_ssl_ctx) as p_resp:
                    p_data = _json.loads(p_resp.read().decode("utf-8"))
                data["posts_count"] = len(p_data.get("data", []))
            except Exception:
                data["posts_count"] = "-"
            results.append({"label": name, **data})
        except Exception as exc:
            try:
                url = f"https://graph.facebook.com/v21.0/{pid}?fields=id,name&access_token={tok}"
                with _req.urlopen(url, timeout=15, context=_ssl_ctx) as resp:
                    data = _json.loads(resp.read().decode("utf-8"))
                results.append({"label": name, **data})
            except Exception as exc2:
                results.append({"label": name, "id": pid, "error": str(exc2)})
    return {"pages": results}


@app.post("/api/affiliate/shopee/ingest")
def ingest_shopee_from_browser(payload: dict[str, Any]) -> dict[str, Any]:
    import uuid
    from pathlib import Path
    from modules.shoope_content.module import _build_caption_and_community, _download_file

    shopee_url = str(payload.get("url") or "").strip()
    title = str(payload.get("title") or "Produk Shopee").strip()
    images = payload.get("images") or []
    video_url = str(payload.get("video") or "").strip()
    custom_note = str(payload.get("custom_note") or "").strip()

    if not images and not video_url:
        raise HTTPException(status_code=400, detail="Tidak ada foto atau video yang dikirim.")

    job_id = uuid.uuid4().hex[:12]
    out_dir = settings.output_dir / job_id
    out_dir.mkdir(parents=True, exist_ok=True)

    caption, community, hook_variants = _build_caption_and_community(title, custom_note)
    default_hook = hook_variants[0]["text"] if hook_variants else ""
    results: list[dict[str, Any]] = []

    if video_url:
        out_video = out_dir / "product_video.mp4"
        try:
            _download_file(video_url, out_video)
            results.append({
                "filename": out_video.name,
                "url": f"/outputs/{job_id}/{out_video.name}",
                "source_url": video_url,
                "title": title,
                "caption": caption,
                "hashtags": f"Community: {community}" if community else "",
                "hook_variants": hook_variants,
            })
        except Exception:
            pass

    if len(images) >= 3:
        images = images[:-1]

    for idx, img_url in enumerate(images, start=1):
        img_path = out_dir / f"img_{idx}.jpg"
        if any(k in img_url.lower() for k in ("avatar", "shop_logo", "_tn.")):
            continue
        try:
            _download_file(img_url, img_path)
            if img_path.stat().st_size < 15000:
                img_path.unlink(missing_ok=True)
                continue
            try:
                from PIL import Image
                with Image.open(img_path) as im:
                    if im.width < 450 or im.height < 450:
                        img_path.unlink(missing_ok=True)
                        continue
            except Exception:
                pass
            results.append({
                "filename": img_path.name,
                "url": f"/outputs/{job_id}/{img_path.name}",
                "source_url": img_url,
                "title": title,
                "caption": caption,
                "hashtags": f"Community: {community}" if community else "",
                "hook_variants": hook_variants,
            })
        except Exception:
            continue

    if not results:
        raise HTTPException(status_code=400, detail="Gagal mengunduh media dari URL yang dikirim.")

    first = results[0]
    gallery = [r["url"] for r in results]
    source_gallery = [r["source_url"] for r in results if r.get("source_url")]
    first["hook_text"] = " ".join((caption.split("\n")[0] or title).split()[:7])
    first["hook_style"] = "warm_cream"
    first["gallery"] = gallery
    first["source_gallery"] = source_gallery
    first["shopee_url"] = shopee_url
    try:
        reels_path = _build_shopee_reels_video(out_dir, gallery)
        first["fb_reels_url"] = f"/outputs/{job_id}/{reels_path.name}"
    except Exception:
        pass

    from core.job_queue import Job, JobStatus

    job = Job(
        id=job_id,
        module_name="shoope_content",
        input_data={"url": shopee_url, "source_title": title},
        output_dir=out_dir,
        status=JobStatus.DONE,
        progress=100,
        stage="Selesai (dari Browser)",
        result={"videos": [first]},
    )
    job_queue._jobs[job_id] = job
    job._persist()

    return {"ok": True, "job_id": job_id}


@app.post("/api/affiliate/hook-slide/regenerate")
def regenerate_hook_slide(payload: dict[str, Any]) -> dict[str, Any]:
    from core.slide_hook import build_hook_slide

    job_id = str(payload.get("job_id") or "").strip()
    hook_text = str(payload.get("hook_text") or "").strip()
    style = str(payload.get("style") or "warm_cream").strip()

    job = job_queue.get(job_id)
    if not job or not job.result or not isinstance(job.result.get("videos"), list) or not job.result["videos"]:
        raise HTTPException(status_code=404, detail="Job tidak ditemukan.")

    first = job.result["videos"][0]
    out_dir = settings.output_dir / job_id
    src_img = next((p for p in sorted(out_dir.glob("img_*.jpg"))), None)
    if not src_img:
        raise HTTPException(status_code=400, detail="Foto produk asli tidak ditemukan.")

    hook_path = out_dir / "hook_slide.jpg"
    build_hook_slide(src_img, hook_path, hook_text, style=style)
    hook_url = f"/outputs/{job_id}/hook_slide.jpg"
    gallery = first.get("gallery") or []
    if not any("hook_slide.jpg" in u for u in gallery):
        has_video = bool(gallery and gallery[0].endswith(".mp4"))
        gallery.insert(1 if has_video else 0, hook_url)
        first["gallery"] = gallery
    first["hook_text"] = hook_text
    first["hook_style"] = style
    job._persist()
    return {"ok": True, "url": f"{hook_url}?t={int(__import__('time').time())}"}


@app.post("/api/affiliate/shopee/login")
def open_shopee_login() -> dict[str, Any]:
    import os
    import subprocess
    from pathlib import Path

    profile_dir = str((Path(__file__).resolve().parent / "data" / "shopee_chrome_profile").resolve())
    chrome_paths = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    chrome_exe = next((p for p in chrome_paths if os.path.exists(p)), "chrome")
    subprocess.Popen([chrome_exe, f"--user-data-dir={profile_dir}", "https://shopee.co.id/buyer/login"])
    return {"ok": True, "message": "Chrome normal dibuka. Silakan login Shopee lalu tutup jendelanya."}


@app.get("/api/affiliate/facebook/posts")
def get_affiliate_fb_posts(page_name: str) -> dict[str, Any]:
    from core.facebook_page_uploader import list_page_posts

    try:
        return {"posts": list_page_posts(page_name)}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.put("/api/affiliate/facebook/posts/{post_id}")
def edit_affiliate_fb_post(post_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    from core.facebook_page_uploader import update_page_post

    try:
        return update_page_post(str(payload.get("page_name") or ""), post_id, str(payload.get("message") or ""))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/affiliate/facebook/posts/{post_id}")
def remove_affiliate_fb_post(post_id: str, page_name: str) -> dict[str, Any]:
    from core.facebook_page_uploader import delete_page_post

    try:
        return delete_page_post(page_name, post_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/affiliate/threads/stats")
def get_affiliate_threads_stats() -> dict[str, Any]:
    import json as _json
    import ssl as _ssl
    import urllib.request as _req

    _ssl_ctx = _ssl._create_unverified_context()

    th_file = CREDENTIALS_DIR / "threads_accounts.json"
    if not th_file.exists():
        return {"accounts": []}
    accounts = _json.loads(th_file.read_text(encoding="utf-8"))
    results = []
    for label, info in accounts.items():
        uid, tok = info.get("user_id", ""), info.get("token", "")
        try:
            url = f"https://graph.threads.net/v1.0/{uid}?fields=id,username,followers_count&access_token={tok}"
            with _req.urlopen(url, timeout=15, context=_ssl_ctx) as resp:
                data = _json.loads(resp.read().decode("utf-8"))
            try:
                p_url = f"https://graph.threads.net/v1.0/{uid}/threads?fields=id&limit=100&access_token={tok}"
                with _req.urlopen(p_url, timeout=10, context=_ssl_ctx) as p_resp:
                    p_data = _json.loads(p_resp.read().decode("utf-8"))
                data["posts_count"] = len(p_data.get("data", []))
            except Exception:
                data["posts_count"] = "-"
            results.append({"label": label, **data})
        except Exception:
            try:
                url = f"https://graph.threads.net/v1.0/{uid}?fields=id,username&access_token={tok}"
                with _req.urlopen(url, timeout=15, context=_ssl_ctx) as resp:
                    data = _json.loads(resp.read().decode("utf-8"))
                try:
                    p_url = f"https://graph.threads.net/v1.0/{uid}/threads?fields=id&limit=100&access_token={tok}"
                    with _req.urlopen(p_url, timeout=10, context=_ssl_ctx) as p_resp:
                        p_data = _json.loads(p_resp.read().decode("utf-8"))
                    data["posts_count"] = len(p_data.get("data", []))
                except Exception:
                    data["posts_count"] = "-"
                results.append({"label": label, **data})
            except Exception as exc:
                results.append({"label": label, "id": uid, "error": str(exc)})
    return {"accounts": results}


@app.get("/api/affiliate/threads/posts")
def get_affiliate_threads_posts(account: str) -> dict[str, Any]:
    import json as _json
    import ssl as _ssl
    import urllib.request as _req

    _ssl_ctx = _ssl._create_unverified_context()

    th_file = CREDENTIALS_DIR / "threads_accounts.json"
    if not th_file.exists():
        return {"posts": []}
    acc = _json.loads(th_file.read_text(encoding="utf-8")).get(account)
    if not acc:
        raise HTTPException(status_code=404, detail=f"Akun Threads tidak dikenal: {account}")
    uid, tok = acc.get("user_id", ""), acc.get("token", "")
    url = f"https://graph.threads.net/v1.0/{uid}/threads?fields=id,text,media_type,media_url,timestamp,permalink&limit=25&access_token={tok}"
    try:
        with _req.urlopen(url, timeout=15) as resp:
            return {"posts": _json.loads(resp.read().decode("utf-8")).get("data", [])}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/affiliate/threads/posts/{post_id}")
def delete_affiliate_threads_post(post_id: str, account: str) -> dict[str, Any]:
    import json as _json
    import ssl as _ssl
    import urllib.request as _req

    _ssl_ctx = _ssl._create_unverified_context()

    th_file = CREDENTIALS_DIR / "threads_accounts.json"
    acc = _json.loads(th_file.read_text(encoding="utf-8")).get(account) if th_file.exists() else None
    if not acc:
        raise HTTPException(status_code=404, detail=f"Akun Threads tidak dikenal: {account}")
    url = f"https://graph.threads.net/v1.0/{post_id}?access_token={acc['token']}"
    req = _req.Request(url, method="DELETE")
    try:
        with _req.urlopen(req, timeout=15, context=_ssl_ctx) as resp:
            return _json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/affiliate/instagram/posts")
def get_affiliate_ig_posts(account: str) -> dict[str, Any]:
    import json as _json
    import ssl as _ssl
    import urllib.request as _req

    _ssl_ctx = _ssl._create_unverified_context()

    ig_file = CREDENTIALS_DIR / "instagram_accounts.json"
    if not ig_file.exists():
        return {"posts": []}
    acc = _json.loads(ig_file.read_text(encoding="utf-8")).get(account)
    if not acc:
        raise HTTPException(status_code=404, detail=f"Akun Instagram tidak dikenal: {account}")
    uid, tok = acc.get("user_id", ""), acc.get("token", "")
    url = f"https://graph.facebook.com/v21.0/{uid}/media?fields=id,caption,media_type,media_url,thumbnail_url,timestamp,permalink,like_count,comments_count&limit=25&access_token={tok}"
    try:
        with _req.urlopen(url, timeout=15) as resp:
            return {"posts": _json.loads(resp.read().decode("utf-8")).get("data", [])}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/affiliate/instagram/stats")
def get_affiliate_ig_stats() -> dict[str, Any]:
    import json as _json
    import ssl as _ssl
    import urllib.request as _req

    _ssl_ctx = _ssl._create_unverified_context()

    ig_file = CREDENTIALS_DIR / "instagram_accounts.json"
    if not ig_file.exists():
        return {"accounts": []}
    accounts = _json.loads(ig_file.read_text(encoding="utf-8"))
    results = []
    for label, info in accounts.items():
        uid = info.get("user_id", "")
        tok = info.get("token", "")
        try:
            url = (
                f"https://graph.facebook.com/v21.0/{uid}"
                f"?fields=id,username,followers_count,follows_count,media_count"
                f"&access_token={tok}"
            )
            with _req.urlopen(url, timeout=15, context=_ssl_ctx) as resp:
                data = _json.loads(resp.read().decode("utf-8"))
            try:
                p_url = f"https://graph.threads.net/v1.0/{uid}/threads?fields=id&limit=100&access_token={tok}"
                with _req.urlopen(p_url, timeout=10, context=_ssl_ctx) as p_resp:
                    p_data = _json.loads(p_resp.read().decode("utf-8"))
                data["posts_count"] = len(p_data.get("data", []))
            except Exception:
                data["posts_count"] = "-"
            results.append({"label": label, **data})
        except Exception as exc:
            results.append({"label": label, "id": uid, "error": str(exc)})
    return {"accounts": results}


@app.post("/api/affiliate/facebook/upload")
def upload_affiliate_facebook(payload: ThreadsUploadRequest) -> dict[str, Any]:
    import os
    from core.facebook_page_uploader import publish_to_facebook_page

    job = job_queue.get(payload.job_id)
    if not job or not job.result or not isinstance(job.result.get("videos"), list):
        raise HTTPException(status_code=404, detail="Job atau hasil tidak ditemukan.")

    target_item = next((v for v in job.result["videos"] if v.get("filename") == payload.filename), None)
    if not target_item:
        raise HTTPException(status_code=404, detail="Item hasil tidak ditemukan.")

    caption = (payload.caption if payload.caption is not None else (target_item.get("caption") or target_item.get("title") or "")).strip()
    shopee_url = _resolve_short_offer_link(target_item.get("shopee_url") or "", target_item.get("title") or "")
    if shopee_url and shopee_url not in caption:
        caption = f"{caption}\n\nbisa check disini\n{shopee_url}".strip()
    media_urls = target_item.get("source_gallery") or target_item.get("gallery") or [target_item.get("url")]
    shopee_url = _resolve_short_offer_link(target_item.get("shopee_url") or "", target_item.get("title") or "")
    comment_text = f"bisa check disini\n{shopee_url}" if shopee_url else ""
    public_base_url = os.environ.get("PUBLIC_BASE_URL", "https://wife-reason-anchor.ngrok-free.dev").strip()

    try:
        res = publish_to_facebook_page(
            page_name=payload.account,
            caption=caption,
            media_urls=media_urls,
            public_base_url=public_base_url,
            comment_text=comment_text,
        )
        target_item["fb_uploaded"] = True
        job._persist()
        _record_posted_product(f"facebook:{payload.account}", shopee_url or target_item.get("title") or "")
        if shopee_url:
            try:
                import urllib.request
                webhook_file = CREDENTIALS_DIR / "sheets_webhook.txt"
                webhook_url = os.environ.get("SHEETS_WEBHOOK_URL", "").strip()
                if not webhook_url and webhook_file.exists():
                    webhook_url = webhook_file.read_text(encoding="utf-8").strip()
                if webhook_url:
                    topic_tag = (target_item.get("hashtags") or "").replace("Community:", "").strip()
                    post_id = str(res.get("id") or res.get("post_id") or "")
                    data = json.dumps({
                        "url": shopee_url,
                        "id": post_id,
                        "topic_tag": topic_tag,
                        "status_product": "no",
                    }).encode("utf-8")
                    req = urllib.request.Request(webhook_url, data=data, headers={"Content-Type": "application/json"}, method="POST")
                    resp_body = urllib.request.urlopen(req, timeout=10).read().decode("utf-8", errors="replace")
                    print(f"[Sheets Webhook FB] OK: {resp_body[:120]}")
            except Exception as wh_exc:
                print(f"[Sheets Webhook FB] Error: {wh_exc}")
        return res
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def _build_shopee_reels_video(out_dir: Path, gallery_urls: list[str], force: bool = False) -> Path:
    """Merge Shopee product video (if any) and carousel images into a single 9:16 Reels MP4."""
    from core.ffmpeg_helper import ffmpeg_helper

    reels_path = out_dir / "fb_reels.mp4"
    if reels_path.exists() and not force:
        return reels_path

    seg_files: list[Path] = []
    try:
        valid_urls = [u for u in gallery_urls[:10] if (out_dir / str(u or "").split("?")[0].rsplit("/", 1)[-1]).exists()]
        for idx, u in enumerate(valid_urls):
            fname = str(u or "").split("?")[0].rsplit("/", 1)[-1]
            src = out_dir / fname
            seg = out_dir / f"_reels_seg_{idx}.mp4"
            is_vid = src.suffix.lower() in (".mp4", ".mov", ".webm")
            active_dot = idx % 3
            dots = ",".join(
                f"drawtext=fontfile='C\\:/Windows/Fonts/arial.ttf':text='●':fontsize={(42 if d == active_dot else 34)}:fontcolor={'white@0.95' if d == active_dot else 'white@0.35'}:shadowcolor=black@0.35:shadowx=1:shadowy=1:x={524 + (d - 1) * 38}:y={(1697 if d == active_dot else 1700)}"
                for d in range(3)
            )
            vf = (
                "[0:v]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,"
                "boxblur=8:2,scale=1080:1920:flags=bilinear,setsar=1[bg];"
                "[0:v]scale=1080:1920:force_original_aspect_ratio=decrease,setsar=1[fg];"
                f"[bg][fg]overlay=(W-w)/2:(H-h)/2,{dots},fps=30[vout]"
            )
            if is_vid:
                try:
                    ffmpeg_helper.run([
                        "-i", str(src),
                        "-filter_complex", vf,
                        "-map", "[vout]", "-map", "0:a:0",
                        "-c:v", "libx264", "-preset", "fast", "-crf", "22",
                        "-c:a", "aac", "-ar", "44100", "-ac", "2", "-b:a", "128k",
                        str(seg),
                    ])
                except Exception:
                    ffmpeg_helper.run([
                        "-i", str(src),
                        "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
                        "-filter_complex", vf,
                        "-map", "[vout]", "-map", "1:a",
                        "-c:v", "libx264", "-preset", "fast", "-crf", "22",
                        "-c:a", "aac", "-ar", "44100", "-ac", "2", "-b:a", "128k",
                        "-shortest", str(seg),
                    ])
            else:
                ffmpeg_helper.run([
                    "-loop", "1", "-t", "2.5", "-i", str(src),
                    "-f", "lavfi", "-t", "2.5", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
                    "-filter_complex", vf,
                    "-map", "[vout]", "-map", "1:a",
                    "-c:v", "libx264", "-preset", "fast", "-crf", "22",
                    "-c:a", "aac", "-ar", "44100", "-ac", "2", "-b:a", "128k",
                    "-shortest", str(seg),
                ])
            if seg.exists():
                seg_files.append(seg)

        if not seg_files:
            raise RuntimeError("Tidak ada media lokal yang bisa digabung menjadi Reels.")

        concat_txt = out_dir / "_reels_concat.txt"
        concat_txt.write_text(
            "\n".join(f"file '{s.as_posix()}'" for s in seg_files),
            encoding="utf-8",
        )
        ffmpeg_helper.run([
            "-f", "concat", "-safe", "0", "-i", str(concat_txt),
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "fast", "-crf", "22",
            "-c:a", "aac", "-ar", "44100", "-ac", "2", "-b:a", "128k",
            "-movflags", "+faststart", str(reels_path),
        ])
        concat_txt.unlink(missing_ok=True)
        return reels_path
    finally:
        for s in seg_files:
            s.unlink(missing_ok=True)


@app.post("/api/affiliate/facebook/preview-reels")
def preview_affiliate_facebook_reels(payload: ThreadsUploadRequest) -> dict[str, Any]:
    job = job_queue.get(payload.job_id)
    if not job or not job.result or not isinstance(job.result.get("videos"), list):
        raise HTTPException(status_code=404, detail="Job atau hasil tidak ditemukan.")

    target_item = next((v for v in job.result["videos"] if v.get("filename") == payload.filename), None)
    if not target_item:
        raise HTTPException(status_code=404, detail="Item hasil tidak ditemukan.")

    gallery_urls = target_item.get("gallery") or [target_item.get("url")]
    try:
        reels_path = _build_shopee_reels_video(job.output_dir, gallery_urls, force=True)
        reels_url = f"/outputs/{job.id}/{reels_path.name}"
        target_item["fb_reels_url"] = reels_url
        job._persist()
        return {"url": reels_url}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def _resolve_short_offer_link(shopee_url: str, title: str = "") -> str:
    """Resolve a long Shopee URL (or product title) to its short offer_link from Google Sheets if available."""
    if shopee_url and "s.shopee.co.id" in shopee_url:
        return shopee_url
    try:
        sheet_data = get_shopee_threads_sheet()
        t_low = title.strip().lower()
        for row in sheet_data.get("items", []):
            item_id = str(row.get("item_id") or "").strip()
            prod_link = str(row.get("product_link") or "").strip()
            offer = str(row.get("offer_link") or "").strip()
            item_name = str(row.get("item_name") or row.get("product_name") or "").strip().lower()
            if not offer:
                continue
            if shopee_url and ((item_id and item_id in shopee_url) or (prod_link and prod_link in shopee_url)):
                return offer
            if t_low and item_name and (t_low[:30] in item_name or item_name[:30] in t_low):
                return offer
    except Exception:
        pass
    return shopee_url


@app.post("/api/affiliate/facebook/upload-reels")
def upload_affiliate_facebook_reels(payload: ThreadsUploadRequest) -> dict[str, Any]:
    from core.facebook_page_uploader import publish_to_facebook_reels

    job = job_queue.get(payload.job_id)
    if not job or not job.result or not isinstance(job.result.get("videos"), list):
        raise HTTPException(status_code=404, detail="Job atau hasil tidak ditemukan.")

    target_item = next((v for v in job.result["videos"] if v.get("filename") == payload.filename), None)
    if not target_item:
        raise HTTPException(status_code=404, detail="Item hasil tidak ditemukan.")

    caption = (payload.caption if payload.caption is not None else (target_item.get("caption") or target_item.get("title") or "")).strip()
    shopee_url = _resolve_short_offer_link(target_item.get("shopee_url") or "", target_item.get("title") or "")
    if shopee_url and shopee_url not in caption:
        caption = f"{caption}\n\nbisa check disini\n{shopee_url}".strip()
    comment_text = ""
    gallery_urls = target_item.get("gallery") or [target_item.get("url")]

    try:
        reels_path = _build_shopee_reels_video(job.output_dir, gallery_urls, force=True)
        res = publish_to_facebook_reels(
            page_name=payload.account,
            caption=caption,
            video_path=reels_path,
            comment_text=comment_text,
        )
        target_item["fb_reels_uploaded"] = True
        target_item["fb_reels_url"] = f"/outputs/{job.id}/{reels_path.name}"
        job._persist()
        _record_posted_product(f"facebook_reels:{payload.account}", shopee_url or target_item.get("title") or "")
        if shopee_url:
            try:
                import urllib.request
                webhook_file = CREDENTIALS_DIR / "sheets_webhook.txt"
                webhook_url = os.environ.get("SHEETS_WEBHOOK_URL", "").strip()
                if not webhook_url and webhook_file.exists():
                    webhook_url = webhook_file.read_text(encoding="utf-8").strip()
                if webhook_url:
                    topic_tag = (target_item.get("hashtags") or "").replace("Community:", "").strip()
                    post_id = str(res.get("id") or "")
                    data = json.dumps({
                        "url": shopee_url,
                        "id": post_id,
                        "topic_tag": topic_tag,
                        "status_product": "no",
                    }).encode("utf-8")
                    req = urllib.request.Request(webhook_url, data=data, headers={"Content-Type": "application/json"}, method="POST")
                    resp_body = urllib.request.urlopen(req, timeout=10).read().decode("utf-8", errors="replace")
                    print(f"[Sheets Webhook FB Reels] OK: {resp_body[:120]}")
            except Exception as wh_exc:
                print(f"[Sheets Webhook FB Reels] Error: {wh_exc}")
        return res
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/affiliate/instagram/upload")
def upload_affiliate_instagram(payload: ThreadsUploadRequest) -> dict[str, Any]:
    import os
    from core.ig_graph_uploader import publish_to_instagram

    job = job_queue.get(payload.job_id)
    if not job or not job.result or not isinstance(job.result.get("videos"), list):
        raise HTTPException(status_code=404, detail="Job atau hasil tidak ditemukan.")

    target_item = next((v for v in job.result["videos"] if v.get("filename") == payload.filename), None)
    if not target_item:
        raise HTTPException(status_code=404, detail="Item hasil tidak ditemukan.")

    caption = (payload.caption if payload.caption is not None else (target_item.get("caption") or target_item.get("title") or "")).strip()
    shopee_url = _resolve_short_offer_link(target_item.get("shopee_url") or "", target_item.get("title") or "")
    if shopee_url and shopee_url not in caption:
        caption = f"{caption}\n\nbisa check disini\n{shopee_url}".strip()
    media_urls = target_item.get("source_gallery") or target_item.get("gallery") or [target_item.get("url")]
    public_base_url = os.environ.get("PUBLIC_BASE_URL", "https://wife-reason-anchor.ngrok-free.dev").strip()

    try:
        res = publish_to_instagram(
            account=payload.account,
            caption=caption,
            media_urls=media_urls,
            public_base_url=public_base_url,
        )
        target_item["ig_uploaded"] = True
        job._persist()
        _record_posted_product(f"instagram:{payload.account}", shopee_url or target_item.get("title") or "")
        if shopee_url:
            try:
                import urllib.request
                webhook_file = CREDENTIALS_DIR / "sheets_webhook.txt"
                webhook_url = os.environ.get("SHEETS_WEBHOOK_URL", "").strip()
                if not webhook_url and webhook_file.exists():
                    webhook_url = webhook_file.read_text(encoding="utf-8").strip()
                if webhook_url:
                    topic_tag = (target_item.get("hashtags") or "").replace("Community:", "").strip()
                    post_id = str(res.get("id") or res.get("post_id") or "")
                    data = json.dumps({
                        "url": shopee_url,
                        "id": post_id,
                        "topic_tag": topic_tag,
                        "status_product": "no",
                    }).encode("utf-8")
                    req = urllib.request.Request(webhook_url, data=data, headers={"Content-Type": "application/json"}, method="POST")
                    resp_body = urllib.request.urlopen(req, timeout=10).read().decode("utf-8", errors="replace")
                    print(f"[Sheets Webhook FB] OK: {resp_body[:120]}")
            except Exception as wh_exc:
                print(f"[Sheets Webhook FB] Error: {wh_exc}")
        return res
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/affiliate/sheet/import-csv")
async def import_affiliate_csv(file: UploadFile = File(...)) -> dict[str, Any]:
    import csv
    import io
    import json as _json
    import urllib.request as _req

    raw = (await file.read()).decode("utf-8-sig", errors="replace")
    try:
        dialect = csv.Sniffer().sniff(raw[:4096], delimiters=",;\t")
    except Exception:
        dialect = csv.excel
    reader = csv.DictReader(io.StringIO(raw), dialect=dialect)
    rows = []
    for r in reader:
        clean = {
            (k or "").strip().lower().replace(" ", "_"): (v or "").strip()
            for k, v in r.items()
            if k
        }
        if not (clean.get("offer_link") or clean.get("product_link") or clean.get("url")):
            continue
        clean.setdefault("status_product", "new")
        rows.append(clean)

    if not rows:
        raise HTTPException(status_code=400, detail="Tidak ada baris produk valid di CSV.")

    webhook_file = CREDENTIALS_DIR / "sheets_webhook.txt"
    if not webhook_file.exists():
        raise HTTPException(status_code=400, detail="sheets_webhook.txt belum ada.")
    webhook_url = webhook_file.read_text(encoding="utf-8").strip()
    data = _json.dumps({"action": "insert_batch", "rows": rows}).encode("utf-8")
    req = _req.Request(webhook_url, data=data, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with _req.urlopen(req, timeout=30) as resp:
            res = _json.loads(resp.read().decode("utf-8"))
        return {"ok": True, "imported": len(rows), "sheet_res": res}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Gagal kirim ke Google Sheets: {exc}") from exc


@app.get("/api/shopee-threads/sheet")
def get_shopee_threads_sheet(
    sheet_url: str = "https://docs.google.com/spreadsheets/d/1WbvHvJG-LkvdPYLgM8Db5OBIR2ro-_ucQwjbFP62V3A/edit?usp=sharing",
) -> dict[str, Any]:
    import csv
    import io
    import re
    import urllib.request

    m = re.search(r"/spreadsheets/d/([a-zA-Z0-9-_]+)", sheet_url)
    if not m:
        raise HTTPException(status_code=400, detail="Link Google Sheets tidak valid.")
    sheet_id = m.group(1)
    csv_url = f"https://docs.google.com/spreadsheets/d/{sheet_id}/export?format=csv"
    try:
        with urllib.request.urlopen(csv_url, timeout=20) as resp:
            text = resp.read().decode("utf-8", errors="replace")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Gagal membaca Google Sheets: {exc}") from exc

    def _parse_num(val: str) -> float:
        s = re.sub(r"[^\d.,]", "", str(val or "")).replace(",", ".")
        if s.count(".") > 1:
            s = s.replace(".", "")
        try:
            return float(s) if s else 0.0
        except ValueError:
            return 0.0

    def _score_item(row: dict[str, str]) -> float:
        import math
        sales = _parse_num(row.get("sales", "0"))
        comm = _parse_num(row.get("commission", "0"))
        comm_rate = _parse_num(row.get("commission_rate", "0"))
        price = _parse_num(row.get("price", "0"))
        post_count = _parse_num(row.get("post_count", "0"))
        status = (row.get("status_product") or "").lower()

        score = 0.0
        score += min(35.0, math.log10(sales + 1.0) * 10.0)
        score += min(30.0, comm / 1000.0)
        score += min(15.0, comm_rate * 1.5)
        if 20000 <= price <= 300000:
            score += 10.0
        elif price > 0:
            score += 4.0
        score -= post_count * 5.0
        if any(bad in status for bad in ("habis", "nonaktif", "sold", "inactive")):
            score -= 50.0
        return round(max(0.0, score), 1)

    reader = csv.DictReader(io.StringIO(text))
    items: list[dict[str, Any]] = []
    for row in reader:
        clean_row: dict[str, Any] = { (k or "").strip(): (v or "").strip() for k, v in row.items() if k }
        url_val = clean_row.get("offer_link") or clean_row.get("product_link") or clean_row.get("url") or ""
        if not url_val:
            continue
        clean_row["url"] = url_val
        if not clean_row.get("product_name") and clean_row.get("item_name"):
            clean_row["product_name"] = clean_row["item_name"]
        clean_row["score"] = _score_item(clean_row)
        items.append(clean_row)
    items.sort(key=lambda x: x.get("score", 0.0), reverse=True)
    return {"items": items}


def _posted_history_path() -> Path:
    p = BASE_DIR / "data" / "affiliate_posted.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


def _load_posted_history() -> dict[str, list[str]]:
    p = _posted_history_path()
    if not p.exists():
        return {}
    try:
        return json.loads(p.read_text(encoding="utf-8")) or {}
    except Exception:
        return {}


def _record_posted_product(account_key: str, product_key: str) -> None:
    if not account_key or not product_key:
        return
    data = _load_posted_history()
    lst = data.setdefault(account_key, [])
    if product_key not in lst:
        lst.append(product_key)
        _posted_history_path().write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


@app.get("/api/affiliate/posted-history")
def get_affiliate_posted_history() -> dict[str, Any]:
    return {"posted": _load_posted_history()}


@app.post("/api/threads/upload")
def upload_to_threads(payload: ThreadsUploadRequest) -> dict[str, Any]:
    import os
    from core.threads_uploader import publish_to_threads

    job = job_queue.get(payload.job_id)
    if not job or not job.result or not isinstance(job.result.get("videos"), list):
        raise HTTPException(status_code=404, detail="Job atau hasil tidak ditemukan.")

    target_item = next((v for v in job.result["videos"] if v.get("filename") == payload.filename), None)
    if not target_item:
        raise HTTPException(status_code=404, detail="Item hasil tidak ditemukan.")

    text = (payload.caption if payload.caption is not None else (target_item.get("caption") or target_item.get("title") or ""))
    full_text = text.strip()
    media_urls = target_item.get("source_gallery") or target_item.get("gallery") or [target_item.get("url")]
    shopee_url = _resolve_short_offer_link(target_item.get("shopee_url") or "", target_item.get("title") or "")
    reply_text = f"bisa check disini\n{shopee_url}" if shopee_url else ""
    public_base_url = os.environ.get("PUBLIC_BASE_URL", "https://wife-reason-anchor.ngrok-free.dev").strip()

    topic_tag = (target_item.get("hashtags") or "").replace("Community:", "").strip()
    try:
        res = publish_to_threads(
            account=payload.account,
            text=full_text,
            media_urls=media_urls,
            public_base_url=public_base_url,
            reply_text=reply_text,
            topic_tag=topic_tag,
        )
        target_item["threads_uploaded"] = True
        job._persist()
        _record_posted_product(f"threads:{payload.account}", shopee_url or target_item.get("title") or "")

        webhook_file = CREDENTIALS_DIR / "sheets_webhook.txt"
        webhook_url = os.environ.get("SHEETS_WEBHOOK_URL", "").strip()
        if not webhook_url and webhook_file.exists():
            webhook_url = webhook_file.read_text(encoding="utf-8").strip()
        if webhook_url and shopee_url:
            try:
                import json as _json
                import urllib.request as _req
                data = _json.dumps({
                    "url": shopee_url,
                    "id": str(res.get("id") or ""),
                    "topic_tag": topic_tag,
                }).encode("utf-8")
                req = _req.Request(webhook_url, data=data, headers={"Content-Type": "application/json"}, method="POST")
                _req.urlopen(req, timeout=10).read()
            except Exception:
                pass

        return res
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class InstagramUploadRequest(BaseModel):
    job_id: str
    filename: str
    caption: str = ""
    account: str = "akun1"


@app.post("/api/instagram/upload")
def upload_to_instagram(payload: InstagramUploadRequest) -> dict[str, Any]:
    from core.instagram_uploader import upload_instagram_reel

    try:
        res = upload_instagram_reel(
            job_id=payload.job_id,
            filename=payload.filename,
            caption=payload.caption,
            account=payload.account,
        )
        job = job_queue.get(payload.job_id)
        if job and job.result and isinstance(job.result.get("videos"), list):
            for v in job.result["videos"]:
                if v.get("filename") == payload.filename:
                    v["ig_uploaded"] = True
            job._persist()
        return res
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/monitor/settings")
def get_monitor_settings() -> dict[str, Any]:
    from services.channel_monitor import get_settings

    return get_settings()


@app.post("/api/monitor/settings")
def save_monitor_settings(payload: dict[str, Any]) -> dict[str, Any]:
    from services.channel_monitor import save_settings, start_monitor_thread

    res = save_settings(payload)
    start_monitor_thread()
    return res


@app.get("/api/monitor/notifications")
def get_monitor_notifications() -> dict[str, Any]:
    from services.channel_monitor import get_notifications, start_monitor_thread

    start_monitor_thread()
    return get_notifications()


@app.post("/api/monitor/check")
def check_monitor_now() -> dict[str, Any]:
    from services.channel_monitor import check_channels_now

    return check_channels_now()


@app.post("/api/monitor/notifications/read")
def read_monitor_notifications() -> dict[str, str]:
    from services.channel_monitor import mark_all_read

    mark_all_read()
    return {"status": "ok"}


@app.delete("/api/monitor/notifications")
def clear_monitor_notifications() -> dict[str, str]:
    from services.channel_monitor import clear_notifications

    clear_notifications()
    return {"status": "cleared"}


@app.on_event("shutdown")
def _on_shutdown() -> None:
    for job in job_queue.list_all():
        if job.status in ("queued", "running"):
            job_queue.cancel(job.id)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="0.0.0.0", port=settings.port, reload=True)
