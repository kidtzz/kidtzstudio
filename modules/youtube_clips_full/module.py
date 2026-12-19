"""YouTube Clips (Full Download): download full video temporarily, pick viral segments, render 9:16 clips, and auto-delete source."""

from __future__ import annotations

import re
import tempfile
from pathlib import Path
from typing import Any

from core.caption_helper import write_word_ass_subtitles
from core.config import CREDENTIALS_DIR, settings
from core.ffmpeg_helper import ffmpeg_helper
from core.job_queue import Job
from modules.youtube_clips.module import (
    _extract_video_id,
    _fetch_youtube_subtitles,
    _get_stream_urls,
    _select_segments,
    _transcribe_from_stream,
    _write_ass_subtitles,
)

NAME = "YouTube Clips (Download Full)"
DESCRIPTION = (
    "Download video YouTube penuh sementara (lebih stabil), potong & gabung segmen terbaik, "
    "lalu hapus file sumber otomatis setelah selesai."
)
INPUT_SCHEMA = [
        {
            "name": "url",
            "label": "URL YouTube",
            "type": "text",
            "required": True,
            "placeholder": "https://www.youtube.com/watch?v=...",
        },
        {
            "name": "num_clips",
            "label": "Jumlah Klip",
            "type": "number",
            "default": 5,
            "min": 1,
            "max": 15,
        },
        {
            "name": "duration",
            "label": "Target Durasi per Klip (detik)",
            "type": "number",
            "default": 45,
            "min": 15,
            "max": 120,
        },
        {
            "name": "quality",
            "label": "Kualitas Download Sementara",
            "type": "select",
            "default": "720",
            "options": [
                {"value": "720", "label": "720p (Lebih Cepat & Hemat Kuota)"},
                {"value": "1080", "label": "1080p (Kualitas Maksimal)"},
            ],
        },
        {
            "name": "layout",
            "label": "Layout Video 9:16",
            "type": "select",
            "default": "blur",
            "options": [
                {"value": "blur", "label": "Fit + Blur Background (Rekomendasi)"},
                {"value": "split_game", "label": "Split Screen (Gameplay Atas + Facecam Bawah)"},
                {"value": "crop", "label": "Center Crop (Zoom 9:16)"},
                {"value": "pad", "label": "Fit + Black Bars"},
            ],
        },
        {
            "name": "language",
            "label": "Bahasa Video",
            "type": "select",
            "default": "auto",
            "options": [
                {"value": "auto", "label": "Auto Detect"},
                {"value": "id", "label": "Indonesia"},
                {"value": "en", "label": "English"},
            ],
        },
    ]


def _download_full_video(
    youtube_url: str,
    output_path: Path,
    max_height: int = 720,
    on_progress=None,
) -> Path:
    """Download full video temporarily using yt-dlp CLI with node js-runtime."""
    import subprocess
    import sys

    fmt = f"bv*[height<={max_height}][ext=mp4]+ba[ext=m4a]/b[height<={max_height}]/18/b"
    cmd = [
        sys.executable,
        "-m",
        "yt_dlp",
        "--js-runtimes",
        "node",
        "-f",
        fmt,
        "--merge-output-format",
        "mp4",
        "--no-check-certificate",
        "--force-overwrites",
        "-o",
        str(output_path),
    ]
    cookies_path = CREDENTIALS_DIR / "youtube_cookies.txt"
    if cookies_path.exists():
        cmd.extend(["--cookies", str(cookies_path)])
    cmd.append(youtube_url)

    if on_progress:
        on_progress(f"Mengunduh video penuh ({max_height}p) sementara...")
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0 or not output_path.exists():
        # Fallback to format 18 (combined MP4) if DASH/SABR returns 403
        fallback_cmd = [c if c != fmt else "18/b[ext=mp4]/b" for c in cmd]
        res = subprocess.run(fallback_cmd, capture_output=True, text=True)
        if res.returncode != 0 or not output_path.exists():
            err = (res.stderr or res.stdout or "Gagal mengunduh video penuh.").strip()
            raise RuntimeError(err.splitlines()[-1] if err else "Gagal mengunduh video penuh.")
    return output_path


def _render_clip_from_local(
    source_path: Path,
    output_path: Path,
    ass_path: Path,
    start: float,
    end: float,
    layout: str,
    language: str,
    hook_title: str = "",
    on_progress=None,
) -> None:
    """Cut [start, end] from local source_full.mp4, sync subtitles, and render 9:16 clip."""
    duration = max(5.0, float(end) - float(start))
    ass_escaped = str(ass_path).replace("\\", "/").replace(":", "\\:")

    hook_filter = ""
    if hook_title and hook_title.strip():
        clean_hook = hook_title.strip().upper()[:42]
        hook_esc = clean_hook.replace("'", "\\'").replace(":", "\\:")
        hook_filter = (
            f",drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='{hook_esc}':fontsize=44:fontcolor=white:"
            "borderw=4:bordercolor=black:x=(w-text_w)/2:y=150"
        )

    raw_clip = output_path.with_name(f"_raw_{output_path.stem}.mp4")
    try:
        # Fast seek & cut from local file
        ffmpeg_helper.run(
            [
                "-ss", f"{start:.2f}",
                "-t", f"{duration:.2f}",
                "-i", str(source_path),
                "-c:v", "libx264",
                "-preset", "ultrafast",
                "-crf", "20",
                "-c:a", "aac",
                "-b:a", "128k",
                str(raw_clip),
            ]
        )

        if settings.groq_api_key:
            import httpx

            clip_wav = output_path.with_name(f"_sub_{output_path.stem}.wav")
            try:
                ffmpeg_helper.run(
                    ["-i", str(raw_clip), "-vn", "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1", str(clip_wav)]
                )
                with clip_wav.open("rb") as f:
                    groq_data: dict[str, Any] = {
                        "model": "whisper-large-v3-turbo",
                        "response_format": "verbose_json",
                        "timestamp_granularities[]": "word",
                    }
                    if language != "auto":
                        groq_data["language"] = language
                    resp = httpx.post(
                        "https://api.groq.com/openai/v1/audio/transcriptions",
                        headers={"Authorization": f"Bearer {settings.groq_api_key}"},
                        data=groq_data,
                        files={"file": ("clip.wav", f, "audio/wav")},
                        timeout=60.0,
                    )
                if resp.is_success:
                    cw = [
                        {"word": w["word"].strip(), "start": float(w["start"]), "end": float(w["end"])}
                        for w in resp.json().get("words", [])
                        if w.get("word", "").strip()
                    ]
                    if cw:
                        write_word_ass_subtitles(cw, 0.0, duration, ass_path)
                        if layout == "split_game":
                            ass_txt = ass_path.read_text(encoding="utf-8").replace(",220,1\n", ",640,1\n")
                            ass_path.write_text(ass_txt, encoding="utf-8")
                        if on_progress:
                            on_progress(f"Groq sync OK: {len(cw)} kata")
            except Exception:
                pass
            finally:
                clip_wav.unlink(missing_ok=True)

        if layout == "blur":
            vf = (
                "[0:v]setpts=PTS-STARTPTS,scale=270:480:force_original_aspect_ratio=increase,"
                "crop=270:480,boxblur=8:2,scale=1080:1920:flags=bilinear,setsar=1[bg];"
                "[0:v]setpts=PTS-STARTPTS,scale=1080:1920:force_original_aspect_ratio=decrease,setsar=1[fg];"
                f"[bg][fg]overlay=(W-w)/2:(H-h)/2,ass='{ass_escaped}'{hook_filter}[vout];"
                "[0:a:0]asetpts=PTS-STARTPTS[aout]"
            )
            filter_args = ["-filter_complex", vf, "-map", "[vout]", "-map", "[aout]"]
        elif layout == "split_game":
            vf = (
                "[0:v]setpts=PTS-STARTPTS,scale=270:480:force_original_aspect_ratio=increase,"
                "crop=270:480,boxblur=8:2,scale=1080:1920:flags=bilinear,setsar=1[bg];"
                "[0:v]setpts=PTS-STARTPTS,crop=iw*0.75:ih:iw*0.125:0,"
                "scale=1080:1160:force_original_aspect_ratio=increase,crop=1080:1160,setsar=1[top];"
                "[0:v]setpts=PTS-STARTPTS,crop=iw*0.34:ih*0.44:iw*0.66:ih*0.54,"
                "scale=1080:640:force_original_aspect_ratio=increase,crop=1080:640,setsar=1[bot];"
                f"[bg][top]overlay=0:40[tmp];[tmp][bot]overlay=0:1200,ass='{ass_escaped}'{hook_filter}[vout];"
                "[0:a:0]asetpts=PTS-STARTPTS[aout]"
            )
            filter_args = ["-filter_complex", vf, "-map", "[vout]", "-map", "[aout]"]
        elif layout == "pad":
            vf = (
                "setpts=PTS-STARTPTS,scale=1080:1920:force_original_aspect_ratio=decrease,"
                "pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black,"
                f"ass='{ass_escaped}'{hook_filter}"
            )
            filter_args = ["-vf", vf, "-af", "asetpts=PTS-STARTPTS"]
        else:
            vf = f"setpts=PTS-STARTPTS,crop=ih*9/16:ih,scale=1080:1920,ass='{ass_escaped}'{hook_filter}"
            filter_args = ["-vf", vf, "-af", "asetpts=PTS-STARTPTS"]

        ffmpeg_helper.run(
            [
                "-i", str(raw_clip),
                "-t", f"{duration:.2f}",
                *filter_args,
                "-c:v", "libx264",
                "-preset", "fast",
                "-crf", "22",
                "-c:a", "aac",
                "-b:a", "128k",
                "-movflags", "+faststart",
                str(output_path),
            ]
        )
    finally:
        raw_clip.unlink(missing_ok=True)


def run(input_data: dict[str, Any], job: Job) -> dict[str, Any]:
    url = str(input_data.get("url", "")).strip()
    if not url:
        raise ValueError("URL YouTube wajib diisi.")

    num_clips = max(1, min(15, int(input_data.get("num_clips", 5))))
    target_duration = max(15, min(120, int(input_data.get("duration", 45))))
    max_height = int(input_data.get("quality", "720") or 720)
    layout = str(input_data.get("layout", "blur"))
    language = str(input_data.get("language", "auto"))

    temp_audio: Path | None = None
    source_full: Path | None = None
    try:
        job.update(10, "Mengambil info & subtitle YouTube...")
        _, _, video_duration, yt_title, yt_uploader = _get_stream_urls(url)
        if yt_title:
            job.title = f"{yt_title} — {yt_uploader}" if yt_uploader else yt_title
            job._persist()

        if video_duration > 36000:
            raise ValueError(f"Video terlalu panjang ({int(video_duration // 60)} menit). Maksimal 10 jam.")

        yt_sub = _fetch_youtube_subtitles(url, job.output_dir, language=language)
        if yt_sub:
            job.update(35, "Subtitle YouTube ditemukan (skip Whisper)!")
            sentences, words = yt_sub
        else:
            job.update(20, "Subtitle YouTube tidak tersedia, mengunduh audio untuk Whisper...")
            sentences, words, temp_audio = _transcribe_from_stream(
                url, job.output_dir, language=language
            )

        job.update(45, f"Mengunduh video penuh ({max_height}p) sementara...")
        source_full = job.output_dir / "source_full.mp4"
        _download_full_video(url, source_full, max_height=max_height, on_progress=job.log)

        job.update(55, "Memilih segmen terbaik dengan LLM...")
        segments = _select_segments(sentences, num_clips, target_duration, video_duration)

        videos: list[dict[str, Any]] = []
        total = len(segments)
        for idx, seg in enumerate(segments, start=1):
            pct = 60 + int((idx - 1) / max(1, total) * 35)
            job.update(pct, f"Merender klip {idx}/{total} (dari file penuh)...")

            ass_path = job.output_dir / f"clip_{idx}.ass"
            _write_ass_subtitles(words, seg["start"], seg["end"], ass_path)

            clip_filename = f"clip_{idx}.mp4"
            clip_path = job.output_dir / clip_filename
            _render_clip_from_local(
                source_path=source_full,
                output_path=clip_path,
                ass_path=ass_path,
                start=seg["start"],
                end=seg["end"],
                layout=layout,
                language=language,
                hook_title=seg["title"],
                on_progress=job.log,
            )
            ass_path.unlink(missing_ok=True)

            creator_tag = (
                "#" + re.sub(r"[^a-zA-Z0-9]", "", yt_uploader.lower())
                if yt_uploader
                else ""
            )
            caption_txt = seg["caption"]
            if yt_uploader and yt_uploader.lower() not in caption_txt.lower():
                caption_txt = f"{caption_txt} (Source: {yt_uploader})"
            hashtags_txt = seg["hashtags"]
            if creator_tag and creator_tag not in hashtags_txt.lower():
                hashtags_txt = f"{hashtags_txt} {creator_tag}".strip()

            videos.append(
                {
                    "filename": clip_filename,
                    "url": f"/outputs/{job.id}/{clip_filename}",
                    "title": seg["title"].strip(),
                    "hook_score": seg.get("hook_score"),
                    "caption": caption_txt.strip(),
                    "hashtags": " ".join(dict.fromkeys(hashtags_txt.split())),
                }
            )
            job.result = {"videos": list(videos)}
            job._persist()

        job.update(98, "Membersihkan file video sementara...")
        return {"videos": videos}
    finally:
        if source_full and source_full.exists():
            source_full.unlink(missing_ok=True)
        if temp_audio and temp_audio.exists():
            temp_audio.unlink(missing_ok=True)
