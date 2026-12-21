"""Facebook Page Graph API uploader for Shopee Content (Affiliate)."""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

CREDENTIALS_FILE = Path(__file__).resolve().parent.parent / "credentials" / "facebook_pages.json"
GRAPH_BASE = "https://graph.facebook.com/v21.0"


def _load_pages() -> dict[str, dict[str, str]]:
    if not CREDENTIALS_FILE.exists():
        return {}
    return json.loads(CREDENTIALS_FILE.read_text(encoding="utf-8"))


def _post_form(url: str, data: dict[str, Any]) -> dict[str, Any]:
    encoded = urllib.parse.urlencode(data).encode("utf-8")
    req = urllib.request.Request(url, data=encoded, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Facebook API error ({e.code}): {body}") from e


def publish_to_facebook_page(
    page_name: str,
    caption: str,
    media_urls: list[str],
    public_base_url: str = "",
    comment_text: str = "",
) -> dict[str, Any]:
    pages = _load_pages()
    page = pages.get(page_name)
    if not page:
        raise ValueError(f"Facebook Page tidak dikenal: {page_name}")

    page_id = page["page_id"]
    token = page["token"]
    base = public_base_url.rstrip("/")
    full_urls = [u if u.startswith("http") else (f"{base}{u}" if base else "") for u in media_urls if u]
    full_urls = [u for u in full_urls if u]

    post_id = ""
    if not full_urls:
        res = _post_form(f"{GRAPH_BASE}/{page_id}/feed", {"message": caption, "access_token": token})
        post_id = res.get("id", "")
    elif len(full_urls) == 1:
        u = full_urls[0]
        is_video = u.lower().endswith((".mp4", ".mov", ".webm"))
        if is_video:
            res = _post_form(
                f"{GRAPH_BASE}/{page_id}/videos",
                {"file_url": u, "description": caption, "access_token": token},
            )
            post_id = res.get("id", "")
        else:
            res = _post_form(
                f"{GRAPH_BASE}/{page_id}/photos",
                {"url": u, "caption": caption, "access_token": token},
            )
            post_id = res.get("post_id") or res.get("id", "")
    else:
        attached_media: list[dict[str, str]] = []
        for u in full_urls[:10]:
            if u.lower().endswith((".mp4", ".mov", ".webm")):
                continue
            photo_res = _post_form(
                f"{GRAPH_BASE}/{page_id}/photos",
                {"url": u, "published": "false", "access_token": token},
            )
            if photo_res.get("id"):
                attached_media.append({"media_fbid": photo_res["id"]})
        if attached_media:
            feed_payload: dict[str, Any] = {"message": caption, "access_token": token}
            for idx, m in enumerate(attached_media):
                feed_payload[f"attached_media[{idx}]"] = json.dumps(m)
            res = _post_form(f"{GRAPH_BASE}/{page_id}/feed", feed_payload)
            post_id = res.get("id", "")
        else:
            res = _post_form(f"{GRAPH_BASE}/{page_id}/feed", {"message": caption, "access_token": token})
            post_id = res.get("id", "")

    if comment_text and post_id:
        try:
            _post_form(f"{GRAPH_BASE}/{post_id}/comments", {"message": comment_text, "access_token": token})
        except Exception:
            pass

    return {"id": post_id, "page": page_name}


def _request_json(url: str, method: str = "GET", data: dict[str, Any] | None = None) -> dict[str, Any]:
    encoded = urllib.parse.urlencode(data).encode("utf-8") if data else None
    req = urllib.request.Request(url, data=encoded, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Facebook API error ({e.code}): {body}") from e


def list_page_posts(page_name: str, limit: int = 25) -> list[dict[str, Any]]:
    page = _load_pages().get(page_name)
    if not page:
        raise ValueError(f"Facebook Page tidak dikenal: {page_name}")
    pid, tok = page["page_id"], page["token"]
    url = f"{GRAPH_BASE}/{pid}/posts?fields=id,message,created_time,full_picture,permalink_url,likes.summary(true),comments.summary(true),shares&limit={limit}&access_token={tok}"
    try:
        return _request_json(url, method="GET").get("data", [])
    except Exception:
        fallback_url = f"{GRAPH_BASE}/{pid}/posts?fields=id,message,created_time,full_picture,permalink_url&limit={limit}&access_token={tok}"
        return _request_json(fallback_url, method="GET").get("data", [])


def update_page_post(page_name: str, post_id: str, message: str) -> dict[str, Any]:
    page = _load_pages().get(page_name)
    if not page:
        raise ValueError(f"Facebook Page tidak dikenal: {page_name}")
    return _request_json(
        f"{GRAPH_BASE}/{post_id}",
        method="POST",
        data={"message": message, "access_token": page["token"]},
    )


def delete_page_post(page_name: str, post_id: str) -> dict[str, Any]:
    page = _load_pages().get(page_name)
    if not page:
        raise ValueError(f"Facebook Page tidak dikenal: {page_name}")
    url = f"{GRAPH_BASE}/{post_id}?access_token={urllib.parse.quote(page['token'])}"
    return _request_json(url, method="DELETE")


def publish_to_facebook_reels(
    page_name: str,
    caption: str,
    video_path: Path,
    comment_text: str = "",
) -> dict[str, Any]:
    """Upload a local MP4 video to Facebook Page Reels via Graph API."""
    page = _load_pages().get(page_name)
    if not page:
        raise ValueError(f"Facebook Page tidak dikenal: {page_name}")
    page_id = str(page.get("page_id") or "").strip()
    token = str(page.get("token") or "").strip()
    if not page_id or not token:
        raise ValueError(f"page_id atau token untuk '{page_name}' belum lengkap.")
    if not video_path.exists():
        raise FileNotFoundError(f"File video Reels tidak ditemukan: {video_path}")

    start_res = _post_form(
        f"{GRAPH_BASE}/{page_id}/video_reels",
        {"upload_phase": "start", "access_token": token},
    )
    video_id = str(start_res.get("video_id") or "").strip()
    upload_url = str(start_res.get("upload_url") or "").strip()
    if not video_id or not upload_url:
        raise RuntimeError(f"Gagal memulai upload Reels: {start_res}")

    video_bytes = video_path.read_bytes()
    req = urllib.request.Request(
        upload_url,
        data=video_bytes,
        headers={
            "Authorization": f"OAuth {token}",
            "offset": "0",
            "file_size": str(len(video_bytes)),
            "Content-Type": "application/octet-stream",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        json.loads(resp.read().decode("utf-8"))

    finish_res = _post_form(
        f"{GRAPH_BASE}/{page_id}/video_reels",
        {
            "upload_phase": "finish",
            "video_id": video_id,
            "video_state": "PUBLISHED",
            "description": caption,
            "access_token": token,
        },
    )
    if not finish_res.get("success", True):
        raise RuntimeError(f"Gagal publish Reels: {finish_res}")

    comment_id = ""
    if comment_text.strip() and video_id:
        try:
            c_res = _post_form(
                f"{GRAPH_BASE}/{video_id}/comments",
                {"message": comment_text.strip(), "access_token": token},
            )
            comment_id = c_res.get("id", "")
        except Exception:
            pass

    return {"id": video_id, "comment_id": comment_id, "page": page_name, "type": "reels"}
