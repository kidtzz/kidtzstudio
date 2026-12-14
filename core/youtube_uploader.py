"""YouTube Shorts uploader using YouTube Data API v3."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from core.config import CREDENTIALS_DIR

SCOPES = [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube.readonly",
]
CLIENT_SECRETS_FILE = CREDENTIALS_DIR / "client_secrets.json"
TOKEN_FILE = CREDENTIALS_DIR / "youtube_token.json"


def upload_short(
    video_path: Path,
    title: str,
    description: str,
    privacy_status: str = "private",
    account: str = "akun1",
) -> dict[str, Any]:
    """Upload a 9:16 video to YouTube Shorts and return video ID + URL."""
    if not CLIENT_SECRETS_FILE.exists():
        raise FileNotFoundError(
            "File 'client_secrets.json' belum ditemukan di folder utama VidForge."
        )
    if not video_path.exists():
        raise FileNotFoundError(f"File video tidak ditemukan: {video_path}")

    from google.auth.transport.requests import Request
    from google.oauth2.credentials import Credentials
    from google_auth_oauthlib.flow import InstalledAppFlow
    from googleapiclient.discovery import build
    from googleapiclient.http import MediaFileUpload

    safe_acc = "".join(c for c in account if c.isalnum() or c in ("_", "-")) or "akun1"
    token_file = CREDENTIALS_DIR / f"youtube_token_{safe_acc}.json"
    if safe_acc == "akun1" and not token_file.exists() and TOKEN_FILE.exists():
        token_file = TOKEN_FILE

    creds = None
    if token_file.exists():
        try:
            creds = Credentials.from_authorized_user_file(str(token_file), SCOPES)
        except Exception:
            creds = None

    if not creds or not creds.valid:
        refreshed = False
        if creds and creds.expired and creds.refresh_token:
            try:
                creds.refresh(Request())
                refreshed = True
            except Exception:
                token_file.unlink(missing_ok=True)
                creds = None
        if not refreshed:
            flow = InstalledAppFlow.from_client_secrets_file(
                str(CLIENT_SECRETS_FILE), SCOPES
            )
            creds = flow.run_local_server(port=8080, prompt="consent")
        token_file.write_text(creds.to_json(), encoding="utf-8")

    youtube = build("youtube", "v3", credentials=creds)
    desc = description.strip()
    if "#shorts" not in desc.lower():
        desc = f"{desc}\n\n#Shorts".strip()

    body = {
        "snippet": {
            "title": title[:100],
            "description": desc[:5000],
            "categoryId": "22",
        },
        "status": {"privacyStatus": privacy_status},
    }
    media = MediaFileUpload(str(video_path), chunksize=-1, resumable=True)
    req = youtube.videos().insert(part="snippet,status", body=body, media_body=media)
    resp = req.execute()
    vid_id = resp["id"]
    return {"video_id": vid_id, "url": f"https://youtube.com/shorts/{vid_id}"}


def get_youtube_analytics(account: str = "akun1") -> dict[str, Any]:
    """Fetch channel stats and recent video statistics for a connected YouTube account."""
    if not CLIENT_SECRETS_FILE.exists():
        raise FileNotFoundError("File 'client_secrets.json' belum ditemukan.")

    from google.auth.transport.requests import Request
    from google.oauth2.credentials import Credentials
    from google_auth_oauthlib.flow import InstalledAppFlow
    from googleapiclient.discovery import build

    safe_acc = "".join(c for c in account if c.isalnum() or c in ("_", "-")) or "akun1"
    token_file = CREDENTIALS_DIR / f"youtube_token_{safe_acc}.json"
    if safe_acc == "akun1" and not token_file.exists() and TOKEN_FILE.exists():
        token_file = TOKEN_FILE

    creds = None
    if token_file.exists():
        try:
            creds = Credentials.from_authorized_user_file(str(token_file))
        except Exception:
            creds = None

    if not creds or not creds.has_scopes(SCOPES):
        flow = InstalledAppFlow.from_client_secrets_file(
            str(CLIENT_SECRETS_FILE), SCOPES
        )
        creds = flow.run_local_server(port=8080, prompt="consent")
        token_file.write_text(creds.to_json(), encoding="utf-8")
    elif not creds.valid and creds.expired and creds.refresh_token:
        try:
            creds.refresh(Request())
        except Exception:
            token_file.unlink(missing_ok=True)
            flow = InstalledAppFlow.from_client_secrets_file(
                str(CLIENT_SECRETS_FILE), SCOPES
            )
            creds = flow.run_local_server(port=8080, prompt="consent")
        token_file.write_text(creds.to_json(), encoding="utf-8")

    youtube = build("youtube", "v3", credentials=creds)
    ch_resp = youtube.channels().list(part="snippet,statistics,contentDetails", mine=True).execute()
    items = ch_resp.get("items", [])
    if not items:
        return {"channel": None, "videos": []}

    ch = items[0]
    ch_stats = ch.get("statistics", {})
    channel_info = {
        "title": ch["snippet"]["title"],
        "subscribers": int(ch_stats.get("subscriberCount", 0)),
        "views": int(ch_stats.get("viewCount", 0)),
        "videos_count": int(ch_stats.get("videoCount", 0)),
    }

    uploads_id = (
        ch.get("contentDetails", {})
        .get("relatedPlaylists", {})
        .get("uploads")
    )
    vid_ids: list[str] = []
    if uploads_id:
        pl_resp = (
            youtube.playlistItems()
            .list(part="contentDetails", playlistId=uploads_id, maxResults=15)
            .execute()
        )
        vid_ids = [it["contentDetails"]["videoId"] for it in pl_resp.get("items", [])]
    videos_out: list[dict[str, Any]] = []
    if vid_ids:
        v_resp = (
            youtube.videos()
            .list(part="snippet,statistics", id=",".join(vid_ids))
            .execute()
        )
        for v in v_resp.get("items", []):
            st = v.get("statistics", {})
            videos_out.append(
                {
                    "id": v["id"],
                    "title": v["snippet"]["title"],
                    "url": f"https://youtube.com/shorts/{v['id']}",
                    "views": int(st.get("viewCount", 0)),
                    "likes": int(st.get("likeCount", 0)),
                    "comments": int(st.get("commentCount", 0)),
                }
            )

    return {"channel": channel_info, "videos": videos_out}
