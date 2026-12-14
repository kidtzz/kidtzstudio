"""Instagram Graph API uploader for Shopee Content (Affiliate)."""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

CREDENTIALS_FILE = Path(__file__).resolve().parent.parent / "credentials" / "instagram_accounts.json"
GRAPH_BASE = "https://graph.facebook.com/v21.0"


def _load_accounts() -> dict[str, dict[str, str]]:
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
        raise RuntimeError(f"Instagram API error ({e.code}): {body}") from e


def _wait_container_ready(creation_id: str, token: str, timeout: int = 60) -> None:
    url = f"{GRAPH_BASE}/{creation_id}?fields=status_code,status&access_token={urllib.parse.quote(token)}"
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            status = data.get("status_code")
            if status == "FINISHED":
                return
            if status == "ERROR":
                raise RuntimeError(f"Instagram media error: {data}")
        except urllib.error.HTTPError:
            pass
        time.sleep(2)


def publish_to_instagram(
    account: str,
    caption: str,
    media_urls: list[str],
    public_base_url: str,
) -> dict[str, Any]:
    accounts = _load_accounts()
    acc = accounts.get(account)
    if not acc:
        raise ValueError(f"Akun Instagram tidak dikenal: {account}")
    if not public_base_url:
        raise ValueError("PUBLIC_BASE_URL wajib diisi agar Instagram bisa mengambil media.")

    user_id = acc["user_id"]
    token = acc["token"]
    create_url = f"{GRAPH_BASE}/{user_id}/media"
    publish_url = f"{GRAPH_BASE}/{user_id}/media_publish"

    base = public_base_url.rstrip("/")
    full_urls = [u if u.startswith("http") else f"{base}{u}" for u in media_urls if u]
    if not full_urls:
        raise ValueError("Tidak ada media untuk di-upload ke Instagram.")

    if len(full_urls) == 1:
        u = full_urls[0]
        is_video = u.lower().endswith((".mp4", ".mov", ".webm"))
        payload = {
            "caption": caption,
            "access_token": token,
        }
        if is_video:
            payload["media_type"] = "REELS"
            payload["video_url"] = u
        else:
            payload["image_url"] = u
        container = _post_form(create_url, payload)
    else:
        child_ids: list[str] = []
        for u in full_urls[:10]:
            is_video = u.lower().endswith((".mp4", ".mov", ".webm"))
            child_payload = {"is_carousel_item": "true", "access_token": token}
            if is_video:
                child_payload["media_type"] = "VIDEO"
                child_payload["video_url"] = u
            else:
                child_payload["image_url"] = u
            child = _post_form(create_url, child_payload)
            _wait_container_ready(child["id"], token)
            child_ids.append(child["id"])
        container = _post_form(
            create_url,
            {
                "media_type": "CAROUSEL",
                "children": ",".join(child_ids),
                "caption": caption,
                "access_token": token,
            },
        )

    creation_id = container["id"]
    _wait_container_ready(creation_id, token)
    published = _post_form(publish_url, {"creation_id": creation_id, "access_token": token})
    return {"id": published.get("id"), "account": account}
