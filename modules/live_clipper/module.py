"""Live Clipper module: record rolling chunks from a live stream and clip best moments."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from core.caption_helper import write_word_ass_subtitles
from core.config import BASE_DIR, CREDENTIALS_DIR, settings
from core.ffmpeg_helper import ffmpeg_helper
from core.job_queue import Job
from core.llm_helper import get_llm_client

NAME = "Live Clipper"
DESCRIPTION = "Pantau livestream (YouTube / Twitch), rekam per segmen, lalu potong momen terbaik jadi 9:16."

INPUT_SCHEMA = [
    {
        "name": "url",
        "label": "Link Live (YouTube / Twitch)",
        "type": "text",
        "required": True,
        "default": "",
        "placeholder": "https://youtube.com/live/... atau https://twitch.tv/...",
    },
    {
        "name": "watch_minutes",
        "label": "Durasi Pantau (menit, 0 = nonstop)",
        "type": "number",
        "required": True,
        "default": 0,
        "min": 0,
        "max": 600,
    },
    {
        "name": "chunk_seconds",
        "label": "Segmen Analisa (detik)",
        "type": "number",
        "required": True,
        "default": 60,
        "min": 30,
        "max": 120,
    },
    {
        "name": "language",
        "label": "Bahasa",
        "type": "select",
        "required": True,
        "default": "id",
        "options": [
            {"label": "Indonesia (id)", "value": "id"},
            {"label": "English (en)", "value": "en"},
            {"label": "Auto-detect", "value": "auto"},
        ],
    },
    {
        "name": "layout",
        "label": "Layout",
        "type": "select",
        "required": True,
        "default": "blur",
        "options": [
            {"label": "Blur Background (Video Full)", "value": "blur"},
            {"label": "Hitam Atas-Bawah (Video Full)", "value": "pad"},
            {"label": "Split Gaming (Atas Game, Bawah Facecam)", "value": "split_game"},
            {"label": "Crop Tengah", "value": "crop"},
        ],
    },
    {
        "name": "audio_offset",
        "label": "Audio Offset (detik, misal 0.5 jika suara lebih cepat)",
        "type": "number",
        "default": 0,
        "step": "0.1",
    },
]


def _get_live_stream_info(url: str) -> tuple[str, str | None, str, str]:
    if "twitch.tv" in url.lower():
        import streamlink

        session = streamlink.Streamlink()
        session.set_option("http-ssl-verify", False)
        streams = session.streams(url)
        stream = streams.get("1080p60") or streams.get("720p60") or streams.get("best")
        if not stream:
            raise RuntimeError("Channel Twitch sedang offline atau stream tidak ditemukan.")
        ch_name = url.rstrip("/").split("/")[-1]
        return stream.url, None, f"Twitch Live - {ch_name}", ch_name

    import yt_dlp

    opts: dict[str, Any] = {
        "format": "best[height<=1080][ext=mp4]/best[height<=1080]/best/bestvideo[height<=1080]+bestaudio",
        "nocheckcertificate": True,
        "js_runtimes": {"node": {}},
        "remote_components": ["ejs:github"],
        "quiet": True,
        "no_warnings": True,
    }
    cookie_file = CREDENTIALS_DIR / "cookies.txt"
    if cookie_file.exists():
        opts["cookiefile"] = str(cookie_file)
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=False)
    req = info.get("requested_formats")
    if req and len(req) >= 2:
        video_url = req[0].get("url")
        audio_url = req[1].get("url")
    else:
        video_url = info.get("url")
        audio_url = None
        if not video_url and info.get("formats"):
            video_url = info["formats"][-1].get("url")
    if not video_url:
        raise RuntimeError("Gagal mengambil stream URL dari livestream.")
    title = str(info.get("title") or "Live Stream").strip()
    uploader = str(info.get("uploader") or "").strip()
    return video_url, audio_url, title, uploader


def _transcribe_chunk(
    chunk_path: Path, output_dir: Path, language: str
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    if settings.groq_api_key:
        import httpx

        mp3 = output_dir / f"{chunk_path.stem}.mp3"
        try:
            ffmpeg_helper.run(
                ["-i", str(chunk_path), "-vn", "-af", "highpass=f=120,dynaudnorm", "-ar", "16000", "-ac", "1", "-b:a", "32k", str(mp3)]
            )
            with mp3.open("rb") as f:
                form: dict[str, Any] = {
                    "model": "whisper-large-v3-turbo",
                    "response_format": "verbose_json",
                    "timestamp_granularities[]": ["word", "segment"],
                }
                if language != "auto":
                    form["language"] = language
                resp = httpx.post(
                    "https://api.groq.com/openai/v1/audio/transcriptions",
                    headers={"Authorization": f"Bearer {settings.groq_api_key}"},
                    data=form,
                    files={"file": ("audio.mp3", f, "audio/mpeg")},
                    timeout=90.0,
                )
            resp.raise_for_status()
            gd = resp.json()
            sentences = [
                {"start": float(s["start"]), "end": float(s["end"]), "text": s["text"].strip()}
                for s in gd.get("segments", [])
                if s.get("text", "").strip()
            ]
            words = [
                {"word": w["word"].strip(), "start": float(w["start"]), "end": float(w["end"])}
                for w in gd.get("words", [])
                if w.get("word", "").strip()
            ]
            return sentences, words
        finally:
            mp3.unlink(missing_ok=True)

    import wave
    import numpy as np
    from faster_whisper import WhisperModel

    wav = output_dir / f"{chunk_path.stem}.wav"
    try:
        ffmpeg_helper.run(
            ["-i", str(chunk_path), "-vn", "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1", str(wav)]
        )
        with wave.open(str(wav), "rb") as wf:
            frames = wf.readframes(wf.getnframes())
        arr = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
        model = WhisperModel("tiny", device="cpu", compute_type="int8")
        lang_arg = None if language == "auto" else language
        segs, _ = model.transcribe(arr, language=lang_arg, word_timestamps=True, vad_filter=True)
        sentences, words = [], []
        for s in segs:
            if s.text.strip():
                sentences.append({"start": float(s.start), "end": float(s.end), "text": s.text.strip()})
            if s.words:
                for w in s.words:
                    if w.word.strip():
                        words.append({"word": w.word.strip(), "start": float(w.start), "end": float(w.end)})
        return sentences, words
    finally:
        wav.unlink(missing_ok=True)


def _pick_best_moment(sentences: list[dict[str, Any]], chunk_dur: float) -> dict[str, Any]:
    lines = [f"[{s['start']:.2f} - {s['end']:.2f}] {s['text']}" for s in sentences]
    prompt = (
        "Nilai potensi FYP potongan livestream gaming/hiburan berikut (1-10) dan pilih 1 momen terbaik (15-45 detik).\n"
        "Fokus pada momen: lucu, ngakak, kaget/jumpscare, menegangkan/clutch, fail kocak, atau reaksi spontan streamer.\n"
        'Kembalikan HANYA JSON objek: {"hook_score": 9, "start": 0.0, "end": 30.0, "title": "...", "caption": "...", "hashtags": "#fyp #shorts #gaming"}\n\n'
        + "\n".join(lines)
    )
    raw = get_llm_client().generate(prompt, system="Kamu adalah editor live clipper profesional.")
    m = re.search(r"\{.*\}", raw, re.DOTALL)
    if m:
        try:
            d = json.loads(m.group(0))
            st = max(0.0, float(d.get("start", 0)))
            en = min(chunk_dur, float(d.get("end", min(chunk_dur, st + 30))))
            if en - st >= 5.0:
                return {
                    "hook_score": int(d.get("hook_score", 7)),
                    "start": st,
                    "end": en,
                    "title": str(d.get("title") or "Live Highlight"),
                    "caption": str(d.get("caption") or ""),
                    "hashtags": str(d.get("hashtags") or "#fyp #shorts #live"),
                }
        except Exception:
            pass

    full = " ".join(s["text"] for s in sentences)
    return {
        "hook_score": 7,
        "start": sentences[0]["start"],
        "end": min(chunk_dur, sentences[-1]["end"]),
        "title": full[:55] or "Live Highlight",
        "caption": full[:140],
        "hashtags": "#fyp #shorts #live",
    }


def _render_live_clip(
    chunk_path: Path,
    ass_path: Path,
    output_path: Path,
    start: float,
    end: float,
    layout: str,
    on_progress: Any = None,
    audio_offset: float = 0.0,
) -> None:
    try:
        ass_escaped = ass_path.relative_to(BASE_DIR).as_posix()
    except ValueError:
        ass_escaped = ass_path.as_posix().replace(":", "\\:")

    dur = max(1.0, end - start)
    if layout == "blur":
        vf = (
            "[0:v]scale=270:480:force_original_aspect_ratio=increase,"
            "crop=270:480,boxblur=8:2,scale=1080:1920:flags=bilinear,setsar=1[bg];"
            "[0:v]scale=1080:1920:force_original_aspect_ratio=decrease,setsar=1[fg];"
            f"[bg][fg]overlay=(W-w)/2:(H-h)/2,ass='{ass_escaped}'[vout]"
        )
        map_args = ["-filter_complex", vf, "-map", "[vout]", "-map", "1:a:0?" if abs(audio_offset) > 0.01 else "0:a:0?"]
    elif layout == "split_game":
        from core.face_helper import detect_facecam_crop

        face_crop = detect_facecam_crop(chunk_path)
        vf = (
            "[0:v]scale=270:480:force_original_aspect_ratio=increase,"
            "crop=270:480,boxblur=8:2,scale=1080:1920:flags=bilinear,setsar=1[bg];"
            "[0:v]crop=iw*0.75:ih:iw*0.125:0,"
            "scale=1080:1160:force_original_aspect_ratio=increase,crop=1080:1160,setsar=1[top];"
            f"[0:v]{face_crop},"
            "scale=1080:640:force_original_aspect_ratio=increase,crop=1080:640,setsar=1[bot];"
            f"[bg][top]overlay=0:40[tmp];[tmp][bot]overlay=0:1200,ass='{ass_escaped}'[vout]"
        )
        map_args = ["-filter_complex", vf, "-map", "[vout]", "-map", "1:a:0?" if abs(audio_offset) > 0.01 else "0:a:0?"]
    elif layout == "pad":
        map_args = [
            "-vf",
            f"scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black,ass='{ass_escaped}'",
            "-map", "0:v:0",
            "-map", "1:a:0?" if abs(audio_offset) > 0.01 else "0:a:0?",
        ]
    else:
        map_args = [
            "-vf", f"crop=ih*9/16:ih,scale=1080:1920,ass='{ass_escaped}'",
            "-map", "0:v:0",
            "-map", "1:a:0?" if abs(audio_offset) > 0.01 else "0:a:0?",
        ]

    input_args = ["-i", str(chunk_path)]
    if abs(audio_offset) > 0.01:
        input_args.extend(["-itsoffset", f"{audio_offset:.3f}", "-i", str(chunk_path)])

    ffmpeg_helper.run(
        [
            *input_args,
            "-ss", f"{start:.3f}",
            "-t", f"{dur:.3f}",
            *map_args,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
            "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart",
            str(output_path),
        ],
        on_progress=on_progress,
    )


def run(input_data: dict[str, Any], job: Job) -> dict[str, Any]:
    url = str(input_data.get("url") or "").strip()
    if not url:
        raise ValueError("Link Live YouTube wajib diisi.")

    watch_minutes = int(input_data.get("watch_minutes") or 0)
    chunk_seconds = int(input_data.get("chunk_seconds") or 60)
    language = str(input_data.get("language") or "id")
    layout = str(input_data.get("layout") or "blur")

    job.update(5, "Mengambil stream URL livestream...")
    video_url, audio_url, yt_title, yt_uploader = _get_live_stream_info(url)
    job.input_data["source_title"] = f"{yt_title} — {yt_uploader}" if yt_uploader else yt_title
    job._persist()

    total_chunks = (watch_minutes * 60) // chunk_seconds if watch_minutes > 0 else 999999
    videos: list[dict[str, Any]] = []

    for idx in range(total_chunks):
        pct = 10 if watch_minutes <= 0 else 10 + int((idx / total_chunks) * 85)
        label_tot = "∞" if watch_minutes <= 0 else str(total_chunks)
        job.update(pct, f"Merekam segmen live {idx + 1}/{label_tot} ({chunk_seconds}s)...")

        chunk_path = job.output_dir / f"_live_chunk_{idx + 1}.ts"
        try:
            rec_args = ["-live_start_index", "-20", "-i", video_url] if "m3u8" in video_url else ["-i", video_url]
            if audio_url:
                rec_args.extend(["-i", audio_url, "-map", "0:v:0", "-map", "1:a:0"])
            if audio_url is None:
                rec_args.extend(["-t", str(chunk_seconds), "-c", "copy", "-avoid_negative_ts", "make_zero", str(chunk_path)])
            else:
                rec_args.extend([
                    "-t", str(chunk_seconds),
                    "-fps_mode", "cfr",
                    "-af", "aresample=async=1:first_pts=0",
                    "-c:v", "libx264", "-preset", "ultrafast",
                    "-c:a", "aac",
                    str(chunk_path),
                ])
            try:
                ffmpeg_helper.run(rec_args)
            except Exception as rec_err:
                job.log(f"Stream URL kedaluwarsa/putus, mencoba refresh URL... ({rec_err})")
                video_url, audio_url, _, _ = _get_live_stream_info(url)
                rec_args = ["-live_start_index", "-20", "-i", video_url] if "m3u8" in video_url else ["-i", video_url]
                if audio_url:
                    rec_args.extend(["-i", audio_url])
                if audio_url is None:
                    rec_args.extend(["-t", str(chunk_seconds), "-c", "copy", str(chunk_path)])
                else:
                    rec_args.extend([
                        "-t", str(chunk_seconds),
                        "-fps_mode", "cfr",
                        "-af", "aresample=async=1:first_pts=0",
                        "-c:v", "libx264", "-preset", "ultrafast",
                        "-c:a", "aac",
                        str(chunk_path),
                    ])
                ffmpeg_helper.run(rec_args)
            job.update(pct + 5, f"Mentranskrip & memilih momen segmen {idx + 1}...")
            sentences, words = _transcribe_chunk(chunk_path, job.output_dir, language)
            if not sentences:
                continue

            moment = _pick_best_moment(sentences, float(chunk_seconds))
            if moment.get("hook_score", 0) < 7:
                job.log(f"Segmen {idx + 1} dilewati (skor {moment.get('hook_score', 0)}/10 < 7)")
                continue
            clip_idx = len(videos) + 1
            ass_path = job.output_dir / f"live_{clip_idx}.ass"
            write_word_ass_subtitles(words, moment["start"], moment["end"], ass_path)
            if "Dialogue:" not in ass_path.read_text(encoding="utf-8", errors="ignore"):
                try:
                    tmp_mp3 = job.output_dir / f"_sub2_{clip_idx}.mp3"
                    ffmpeg_helper.run([
                        "-ss", str(moment["start"]), "-to", str(moment["end"]),
                        "-i", str(chunk_path), "-vn", "-ar", "16000", "-ac", "1", "-b:a", "32k", str(tmp_mp3),
                    ])
                    _, words2 = _transcribe_chunk(tmp_mp3, language=language)
                    tmp_mp3.unlink(missing_ok=True)
                    if words2:
                        shifted = [{"word": w["word"], "start": w["start"] + moment["start"], "end": w["end"] + moment["start"]} for w in words2]
                        write_word_ass_subtitles(shifted, moment["start"], moment["end"], ass_path)
                except Exception:
                    pass
            if layout == "split_game":
                ass_txt = ass_path.read_text(encoding="utf-8").replace(",220,1\n", ",640,1\n")
                ass_path.write_text(ass_txt, encoding="utf-8")

            out_name = f"live_clip_{clip_idx}.mp4"
            _render_live_clip(
                chunk_path, ass_path, job.output_dir / out_name,
                moment["start"], moment["end"], layout,
                on_progress=job.log,
                audio_offset=float(input_data.get("audio_offset") or 0.0),
            )
            ass_path.unlink(missing_ok=True)

            creator_tag = (
                "#" + re.sub(r"[^a-zA-Z0-9]", "", yt_uploader.lower())
                if yt_uploader
                else ""
            )
            caption_txt = moment["caption"].strip()
            if yt_uploader and yt_uploader.lower() not in caption_txt.lower():
                caption_txt = f"{caption_txt} (Source: {yt_uploader})".strip()
            hashtags_txt = moment["hashtags"]
            if creator_tag and creator_tag not in hashtags_txt.lower():
                hashtags_txt = f"{hashtags_txt} {creator_tag}".strip()

            videos.append(
                {
                    "filename": out_name,
                    "url": f"/outputs/{job.id}/{out_name}",
                    "title": moment["title"].strip(),
                    "hook_score": moment.get("hook_score"),
                    "caption": caption_txt,
                    "hashtags": " ".join(dict.fromkeys(hashtags_txt.split())),
                }
            )
            job.result = {"videos": list(videos)}
            job._persist()
        finally:
            chunk_path.unlink(missing_ok=True)

    job.update(98, "Selesai memantau livestream.")
    return {"videos": videos}
