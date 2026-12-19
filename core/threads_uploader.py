"""Threads Graph API uploader for KidtzStudio."""

from __future__ import annotations

import json
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

try:
    import certifi
    _SSL_CTX = ssl.create_default_context(cafile=certifi.where())
except Exception:
    _SSL_CTX = ssl._create_unverified_context()

CREDENTIALS_FILE = Path(__file__).resolve().parent.parent / "credentials" / "threads_accounts.json"


def _load_accounts() -> dict[str, dict[str, str]]:
    if not CREDENTIALS_FILE.exists():
        return {}
    return json.loads(CREDENTIALS_FILE.read_text(encoding="utf-8"))

GRAPH_BASE = "https://graph.threads.net/v1.0"


def _post_form(url: str, data: dict[str, Any]) -> dict[str, Any]:
    encoded = urllib.parse.urlencode(data).encode("utf-8")
    req = urllib.request.Request(url, data=encoded, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=30, context=_SSL_CTX) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Threads API error ({e.code}): {body}") from e


def _wait_container_ready(creation_id: str, token: str, timeout: int = 45) -> None:
    """Poll Threads container status until FINISHED."""
    url = f"{GRAPH_BASE}/{creation_id}?fields=status,error_message&access_token={urllib.parse.quote(token)}"
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=15, context=_SSL_CTX) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            status = data.get("status")
            if status == "FINISHED":
                return
            if status == "ERROR":
                raise RuntimeError(f"Threads media error: {data.get('error_message') or data}")
        except urllib.error.HTTPError:
            pass
        time.sleep(2)


def publish_to_threads(
    account: str,
    text: str,
    media_urls: list[str] | None = None,
    public_base_url: str = "",
    reply_text: str = "",
    topic_tag: str = "",
) -> dict[str, Any]:
    """Publish text, single media, or carousel post to Threads."""
    accounts = _load_accounts()
    acc = accounts.get(account)
    if not acc:
        raise ValueError(f"Akun Threads tidak dikenal: {account}")

    text = text[:500]
    reply_text = reply_text[:500]
    user_id = acc["user_id"]
    token = acc["token"]
    create_url = f"{GRAPH_BASE}/{user_id}/threads"
    publish_url = f"{GRAPH_BASE}/{user_id}/threads_publish"

    full_urls: list[str] = []
    if public_base_url and media_urls:
        base = public_base_url.rstrip("/")
        full_urls = [u if u.startswith("http") else f"{base}{u}" for u in media_urls]

    if not full_urls:
        payload = {"media_type": "TEXT", "text": text, "access_token": token}
        if topic_tag:
            payload["topic_tag"] = topic_tag
        container = _post_form(create_url, payload)
    elif len(full_urls) == 1:
        u = full_urls[0]
        is_video = u.lower().endswith((".mp4", ".mov", ".webm"))
        payload = {
            "media_type": "VIDEO" if is_video else "IMAGE",
            "video_url" if is_video else "image_url": u,
            "text": text,
            "access_token": token,
        }
        if topic_tag:
            payload["topic_tag"] = topic_tag
        container = _post_form(create_url, payload)
        if is_video:
            time.sleep(5)
    else:
        child_ids: list[str] = []
        for u in full_urls[:10]:
            is_video = u.lower().endswith((".mp4", ".mov", ".webm"))
            child_payload = {
                "media_type": "VIDEO" if is_video else "IMAGE",
                "video_url" if is_video else "image_url": u,
                "is_carousel_item": "true",
                "access_token": token,
            }
            child = _post_form(create_url, child_payload)
            _wait_container_ready(child["id"], token)
            child_ids.append(child["id"])
        time.sleep(3)
        carousel_payload = {
            "media_type": "CAROUSEL",
            "children": ",".join(child_ids),
            "text": text,
            "access_token": token,
        }
        if topic_tag:
            carousel_payload["topic_tag"] = topic_tag
        container = _post_form(create_url, carousel_payload)

    creation_id = container["id"]
    _wait_container_ready(creation_id, token)
    time.sleep(2)
    try:
        published = _post_form(
            publish_url,
            {"creation_id": creation_id, "access_token": token},
        )
    except Exception:
        time.sleep(4)
        published = _post_form(
            publish_url,
            {"creation_id": creation_id, "access_token": token},
        )
    post_id = published.get("id")
    if reply_text and post_id:
        time.sleep(3)
        try:
            reply_container = _post_form(
                create_url,
                {
                    "media_type": "TEXT",
                    "text": reply_text,
                    "reply_to_id": post_id,
                    "access_token": token,
                },
            )
            _wait_container_ready(reply_container["id"], token)
            _post_form(
                publish_url,
                {"creation_id": reply_container["id"], "access_token": token},
            )
        except Exception:
            pass
    return {"id": post_id, "account": account}
