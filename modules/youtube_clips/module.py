"""YouTube Clips module: download, transcribe, pick viral segments, and render 9:16 clips."""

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

NAME = "YouTube Clips"
DESCRIPTION = (
    "Download video YouTube, transkrip dengan faster-whisper, pilih segmen terbaik "
    "via LLM, lalu render klip 9:16 dengan caption animasi per kata."
)

INPUT_SCHEMA = [
    {
        "name": "url",
        "label": "Link YouTube",
        "type": "text",
        "required": True,
        "default": "",
        "placeholder": "https://youtube.com/watch?v=...",
    },
    {
        "name": "num_clips",
        "label": "Jumlah Klip",
        "type": "number",
        "required": True,
        "default": 5,
        "min": 1,
        "max": 20,
    },
    {
        "name": "target_duration",
        "label": "Durasi (detik)",
        "type": "number",
        "required": True,
        "default": 30,
        "min": 20,
        "max": 60,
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
        "name": "llm_provider",
        "label": "Provider LLM",
        "type": "select",
        "required": False,
        "default": "",
        "options": [
            {"label": "Default (Gemini)", "value": ""},
            {"label": "Gemini", "value": "gemini"},
            {"label": "Offline (Mock)", "value": "mock"},
            {"label": "OpenAI / Groq", "value": "openai"},
        ],
    },
    {
        "name": "llm_model",
        "label": "Model LLM",
        "type": "select",
        "required": False,
        "default": "",
        "options": [
            {"label": "Default (Gemini 3.5 Flash Lite)", "value": ""},
            {"label": "Gemini 3.5 Flash Lite", "value": "gemini-3.5-flash-lite"},
            {"label": "Gemini 2.5 Pro", "value": "gemini-2.5-pro"},
        ],
    },
    {
        "name": "parallel_render",
        "label": "Render Paralel",
        "type": "select",
        "required": False,
        "default": "false",
        "options": [
            {"label": "Mati (Berurutan)", "value": "false"},
            {"label": "Aktif (Paralel)", "value": "true"},
        ],
    },
    {
        "name": "video_encoder",
        "label": "Encoder Video",
        "type": "select",
        "required": False,
        "default": "libx264",
        "options": [
            {"label": "CPU (libx264)", "value": "libx264"},
            {"label": "NVIDIA GPU (h264_nvenc)", "value": "h264_nvenc"},
            {"label": "Intel GPU (h264_qsv)", "value": "h264_qsv"},
            {"label": "AMD GPU (h264_amf)", "value": "h264_amf"},
        ],
    },
]

MAX_DURATION_SECONDS = 36000  # 10 hours (streaming mode)


def _fetch_youtube_subtitles(
    url: str, output_dir: Path, language: str
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]] | None:
    """Try fetching YouTube subtitles/auto-captions (json3) in 1-2 seconds."""
    import yt_dlp

    langs = ["id", "en"] if language == "auto" else [language, "en", "id"]
    opts = {
        "skip_download": True,
        "writesubtitles": True,
        "writeautomaticsub": True,
        "subtitlesformat": "json3",
        "subtitleslangs": langs,
        "outtmpl": str(output_dir / "subs.%(ext)s"),
        "quiet": True,
        "no_warnings": True,
    }
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            ydl.download([url])
    except Exception:
        pass

    sub_files = list(output_dir.glob("subs.*.json3"))
    if not sub_files:
        return None

    try:
        data = json.loads(sub_files[0].read_text(encoding="utf-8"))
        sentences: list[dict[str, Any]] = []
        words: list[dict[str, Any]] = []

        for ev in data.get("events", []):
            segs = ev.get("segs")
            if not segs:
                continue
            ev_start = float(ev.get("tStartMs", 0)) / 1000.0
            ev_dur = float(ev.get("dDurationMs", 2000)) / 1000.0
            ev_end = ev_start + ev_dur

            seg_texts: list[str] = []
            for idx, s in enumerate(segs):
                raw_txt = s.get("utf8", "").replace("\n", " ")
                txt = re.sub(r"\[[^\]]*\]|\([^)]*\)", "", raw_txt).strip()
                if not txt:
                    continue
                seg_texts.append(txt)
                w_start = ev_start + float(s.get("tOffsetMs", 0)) / 1000.0
                if idx + 1 < len(segs) and "tOffsetMs" in segs[idx + 1]:
                    w_end = ev_start + float(segs[idx + 1]["tOffsetMs"]) / 1000.0
                else:
                    w_end = ev_end
                words.append(
                    {"word": txt, "start": w_start, "end": max(w_start + 0.1, w_end)}
                )

            full_text = " ".join(seg_texts).strip()
            if full_text:
                sentences.append({"start": ev_start, "end": ev_end, "text": full_text})

        words.sort(key=lambda w: w["start"])
        if sentences and words:
            return sentences, words
        return None
    finally:
        for f in sub_files:
            f.unlink(missing_ok=True)


def _get_stream_urls(url: str) -> tuple[str, str | None, float, str, str]:
    """Extract direct video/audio stream URLs without downloading the full video."""
    import yt_dlp

    opts: dict[str, Any] = {
        "js_runtimes": {"node": {}},
        "remote_components": ["ejs:github"],
        "quiet": True,
        "no_warnings": True,
    }
    cookie_file = CREDENTIALS_DIR / "cookies_youtube.txt"
    if not cookie_file.exists():
        cookie_file = CREDENTIALS_DIR / "cookies.txt"
    if cookie_file.exists():
        opts["cookiefile"] = str(cookie_file)
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=False)

    duration = float(info.get("duration") or 0)
    if duration > MAX_DURATION_SECONDS:
        mins = int(duration // 60)
        raise ValueError(
            f"Video berdurasi {mins} menit, melebihi batas maksimal 60 menit."
        )

    req = info.get("requested_formats")
    if req and len(req) >= 2:
        video_url = req[0]["url"]
        audio_url = req[1]["url"]
    else:
        video_url = info["url"]
        audio_url = None

    title = str(info.get("title") or "").strip()
    uploader = str(info.get("uploader") or "").strip()
    return video_url, audio_url, duration, title, uploader


def _transcribe_from_stream(
    url: str, output_dir: Path, language: str
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], Path]:
    """Download audio-only via yt-dlp (fast chunked), convert to WAV, and transcribe."""
    import wave
    import numpy as np
    import yt_dlp
    from faster_whisper import WhisperModel

    raw_audio_tmpl = str(output_dir / "temp_raw_audio.%(ext)s")
    dl_opts: dict[str, Any] = {
        "format": "bestaudio/best",
        "outtmpl": raw_audio_tmpl,
        "js_runtimes": {"node": {}},
        "remote_components": ["ejs:github"],
        "quiet": True,
        "no_warnings": True,
    }
    cookie_file = CREDENTIALS_DIR / "cookies_youtube.txt"
    if not cookie_file.exists():
        cookie_file = CREDENTIALS_DIR / "cookies.txt"
    if cookie_file.exists():
        dl_opts["cookiefile"] = str(cookie_file)
    with yt_dlp.YoutubeDL(dl_opts) as ydl:
        ydl.download([url])

    raw_files = list(output_dir.glob("temp_raw_audio.*"))
    if not raw_files:
        raise RuntimeError("Gagal mengunduh audio dari YouTube.")
    raw_audio = raw_files[0]

    if settings.groq_api_key:
        import httpx

        audio_mp3 = output_dir / "temp_groq.mp3"
        try:
            ffmpeg_helper.run(
                [
                    "-i",
                    str(raw_audio),
                    "-vn",
                    "-af",
                    "highpass=f=200,lowpass=f=3200,afftdn=nf=-25",
                    "-ar",
                    "16000",
                    "-ac",
                    "1",
                    "-b:a",
                    "32k",
                    str(audio_mp3),
                ]
            )
        finally:
            raw_audio.unlink(missing_ok=True)

        try:
            max_bytes = 20 * 1024 * 1024
            if audio_mp3.stat().st_size > max_bytes:
                chunk_pattern = output_dir / f"{audio_mp3.stem}_part_%03d.mp3"
                ffmpeg_helper.run(
                    [
                        "-i", str(audio_mp3),
                        "-f", "segment",
                        "-segment_time", "1200",
                        "-c", "copy",
                        str(chunk_pattern),
                    ]
                )
                part_files = sorted(output_dir.glob(f"{audio_mp3.stem}_part_*.mp3"))
            else:
                part_files = [audio_mp3]

            sentences = []
            words = []
            offset_sec = 0.0
            for idx_p, part_path in enumerate(part_files):
                with part_path.open("rb") as f:
                    data_form: dict[str, Any] = {
                        "model": "whisper-large-v3-turbo",
                        "response_format": "verbose_json",
                        "timestamp_granularities[]": ["word", "segment"],
                    }
                    if language != "auto":
                        data_form["language"] = language
                    resp = httpx.post(
                        "https://api.groq.com/openai/v1/audio/transcriptions",
                        headers={"Authorization": f"Bearer {settings.groq_api_key}"},
                        data=data_form,
                        files={"file": (part_path.name, f, "audio/mpeg")},
                        timeout=180.0,
                    )
                resp.raise_for_status()
                gdata = resp.json()
                for s in gdata.get("segments", []):
                    if s.get("text", "").strip():
                        sentences.append({
                            "start": float(s["start"]) + offset_sec,
                            "end": float(s["end"]) + offset_sec,
                            "text": s["text"].strip(),
                        })
                for w in gdata.get("words", []):
                    if w.get("word", "").strip():
                        words.append({
                            "word": w["word"].strip(),
                            "start": float(w["start"]) + offset_sec,
                            "end": float(w["end"]) + offset_sec,
                        })
                offset_sec += float(gdata.get("duration") or 1200.0)
                if part_path != audio_mp3:
                    part_path.unlink(missing_ok=True)
            if not sentences:
                raise RuntimeError("Transkrip Groq kosong.")
            return sentences, words, audio_mp3
        except Exception:
            audio_mp3.unlink(missing_ok=True)
            raise

    audio_wav = output_dir / "temp_audio.wav"
    try:
        ffmpeg_helper.run(
            [
                "-i",
                str(raw_audio),
                "-vn",
                "-acodec",
                "pcm_s16le",
                "-ar",
                "16000",
                "-ac",
                "1",
                str(audio_wav),
            ]
        )
    finally:
        raw_audio.unlink(missing_ok=True)

    with wave.open(str(audio_wav), "rb") as wf:
        frames = wf.readframes(wf.getnframes())
    audio_array = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0

    model = WhisperModel("tiny", device="cpu", compute_type="int8")
    lang_arg = None if language == "auto" else language
    segments_iter, _ = model.transcribe(
        audio_array,
        language=lang_arg,
        word_timestamps=True,
        vad_filter=True,
    )

    sentences: list[dict[str, Any]] = []
    words: list[dict[str, Any]] = []
    for seg in segments_iter:
        text = seg.text.strip()
        if text:
            sentences.append(
                {"start": float(seg.start), "end": float(seg.end), "text": text}
            )
        if seg.words:
            for w in seg.words:
                w_text = w.word.strip()
                if w_text:
                    words.append(
                        {
                            "word": w_text,
                            "start": float(w.start),
                            "end": float(w.end),
                        }
                    )

    if not sentences:
        raise RuntimeError("Transkrip kosong: tidak ada ucapan yang terdeteksi.")
    return sentences, words, audio_wav


def _fallback_segments(
    sentences: list[dict[str, Any]], num_clips: int, target_duration: float
) -> list[dict[str, Any]]:
    """Score candidate windows across the whole video and pick top non-overlapping clips."""
    power_words = {
        "kenapa", "rahasia", "ternyata", "jangan", "gila", "parah", "penting",
        "fakta", "bahaya", "solusi", "tips", "cara", "why", "secret", "never",
        "crazy", "insane", "truth", "hack", "mistake",
    }
    candidates: list[dict[str, Any]] = []
    i = 0
    while i < len(sentences):
        cur_start = sentences[i]["start"]
        cur_end = sentences[i]["end"]
        cur_texts = [sentences[i]["text"]]
        j = i + 1
        while j < len(sentences) and (sentences[j]["end"] - cur_start) <= target_duration:
            cur_end = sentences[j]["end"]
            cur_texts.append(sentences[j]["text"])
            j += 1

        full = " ".join(cur_texts)
        dur = max(1.0, cur_end - cur_start)
        words_lower = full.lower().split()
        density = len(words_lower) / dur
        kw_hits = sum(1 for w in words_lower if w.strip(".,!?") in power_words)
        punct_hits = full.count("?") * 2 + full.count("!")
        score = min(10, max(5, int(5 + density + kw_hits * 1.5 + punct_hits)))

        candidates.append(
            {
                "start": cur_start,
                "end": cur_end,
                "hook_score": score,
                "title": full[:55],
                "caption": full[:140],
                "hashtags": "#shorts #youtubeclips #vidforge",
            }
        )
        i = max(i + 1, j)

    candidates.sort(key=lambda c: c["hook_score"], reverse=True)
    picked: list[dict[str, Any]] = []
    for c in candidates:
        if any(not (c["end"] <= p["start"] or c["start"] >= p["end"]) for p in picked):
            continue
        picked.append(c)
        if len(picked) >= num_clips:
            break
    return picked


def _select_segments(
    sentences: list[dict[str, Any]],
    num_clips: int,
    target_duration: float,
    video_duration: float,
    language: str = "id",
) -> list[dict[str, Any]]:
    """Ask LLM for best non-overlapping segments, with safe fallback."""
    transcript_lines = [
        f"[{s['start']:.2f} - {s['end']:.2f}] {s['text']}" for s in sentences
    ]
    # Summarize/compress into full-video coverage so LLM sees start-to-end
    if len(transcript_lines) > 350:
        step = max(2, len(transcript_lines) // 300)
        full_transcript = "\n".join(transcript_lines[::step])
    else:
        full_transcript = "\n".join(transcript_lines)

    prompt = (
        f"Analisa SELURUH transkrip video berikut dari awal sampai akhir. Pertama, pahami topik/genre utama video "
        f"(misal: edukasi, finansial/investasi, gaming, komedi, podcast, teknologi, dll), lalu beri rating hook/FYP (1-10) "
        f"pada tiap bagian dan pilih {num_clips} klip TERBAIK dengan potensi FYP & views TERTINGGI sesuai genre-nya.\n"
        f"Durasi target sekitar {int(target_duration)} detik hanya patokan — boleh lebih pendek atau lebih panjang "
        "(misal 15-75 detik) agar cerita/penjelasan selesai tuntas dan tidak terpotong aneh.\n"
        "Kriteria Pemilihan Klip Terbaik & FYP:\n"
        "- Sesuaikan dengan genre: jika Edukasi ambil insight/fakta paling daging & praktis; jika Finansial ambil strategi/analisis paling tajam & berani; jika Gaming ambil momen paling seru, clutch, atau lucu; jika Podcast/Talkshow ambil opini kuat, debat, atau cerita paling menarik.\n"
        "- 3 detik pertama WAJIB langsung berupa hook kuat yang menahan penonton (pernyataan mengejutkan, pertanyaan tajam, emosi, atau aksi seru) — hindari basa-basi.\n"
        "- Sebar pilihan klip secara merata dari AWAL, TENGAH, hingga AKHIR video (JANGAN hanya mengambil dari menit-menit awal).\n"
        "- Satu klip harus berupa satu ide/cerita utuh (tidak terpotong di tengah kalimat).\n"
        "- Segmen TIDAK boleh saling tumpang tindih.\n"
        "- Buat 'title' singkat yang memancing rasa penasaran, 'caption' yang mengajak penonton berkomentar, "
        f"dan 'hashtags' relevan (#fyp #shorts + topik). WAJIB gunakan bahasa '{language}' untuk title dan caption.\n"
        "- Kembalikan HANYA JSON array valid:\n"
        '[{"start": 0.0, "end": 30.0, "hook_score": 9, "title": "...", '
        '"caption": "...", "hashtags": "#fyp #shorts #tag1 #tag2"}]\n\n'
        "Transkrip:\n" + full_transcript
    )

    llm = get_llm_client()
    raw = llm.generate(prompt, system="Kamu adalah editor video pendek profesional.")

    parsed: list[dict[str, Any]] = []
    match = re.search(r"\[.*\]", raw, re.DOTALL)
    if match:
        try:
            data = json.loads(match.group(0))
            if isinstance(data, list):
                parsed = data
        except json.JSONDecodeError:
            parsed = []

    if not parsed:
        return _fallback_segments(sentences, num_clips, target_duration)

    cleaned: list[dict[str, Any]] = []
    last_end = 0.0
    for item in sorted(parsed, key=lambda x: float(x.get("start", 0))):
        start = max(last_end, float(item.get("start", 0)))
        end = min(video_duration, float(item.get("end", start + target_duration)))
        # Snap start and end to nearest sentence boundaries
        if sentences:
            nearest_start = min(sentences, key=lambda s: abs(s["start"] - start))
            if nearest_start["start"] >= last_end and nearest_start["start"] < end - 5.0:
                start = nearest_start["start"]
            nearest_end = min(sentences, key=lambda s: abs(s["end"] - end))
            if nearest_end["end"] > start + 5.0:
                end = min(video_duration, nearest_end["end"])
            min_dur = max(15.0, target_duration * 0.75)
            if end - start < min_dur:
                for s in sentences:
                    if s["end"] >= start + min_dur:
                        end = min(video_duration, s["end"])
                        break
        if end - start < 3.0:
            continue
        cleaned.append(
            {
                "start": start,
                "end": end,
                "hook_score": int(item.get("hook_score", 7)),
                "title": str(item.get("title") or "YouTube Clip"),
                "caption": str(item.get("caption") or ""),
                "hashtags": str(item.get("hashtags") or "#shorts #vidforge"),
            }
        )
        last_end = end
        if len(cleaned) >= num_clips:
            break

    result = cleaned or _fallback_segments(sentences, num_clips, target_duration)
    result.sort(key=lambda x: x.get("hook_score", 0), reverse=True)
    return result


def _fmt_ass_time(seconds: float) -> str:
    sec = max(0.0, seconds)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = sec % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def _write_ass_subtitles(
    words: list[dict[str, Any]], clip_start: float, clip_end: float, ass_path: Path
) -> None:
    write_word_ass_subtitles(words, clip_start, clip_end, ass_path)


def _unused_old_ass(
    words: list[dict[str, Any]], clip_start: float, clip_end: float, ass_path: Path
) -> None:
    """Create ASS subtitle file with word-by-word highlight at bottom-center."""
    clip_words = [
        w for w in words if w["end"] > clip_start and w["start"] < clip_end
    ]

    header = (
        "[Script Info]\n"
        "ScriptType: v4.00+\n"
        "PlayResX: 1080\n"
        "PlayResY: 1920\n\n"
        "[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, "
        "OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, "
        "Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
        "Style: Default,Arial,64,&H00FFFFFF,&H0000FFFF,&H00000000,&H80000000,"
        "-1,0,0,0,100,100,0,0,1,4,2,2,60,60,220,1\n\n"
        "[Events]\n"
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    )

    events: list[str] = []
    chunk_size = 4
    prev_end = 0.0
    for i in range(0, len(clip_words), chunk_size):
        chunk = clip_words[i : i + chunk_size]
        for idx, active_w in enumerate(chunk):
            w_start = max(prev_end, active_w["start"] - clip_start)
            w_end = max(w_start + 0.12, active_w["end"] - clip_start)
            prev_end = w_end
            parts = []
            for j, w in enumerate(chunk):
                safe = w["word"].replace("{", "").replace("}", "")
                if j == idx:
                    parts.append(r"{\c&H00FFFF&}" + safe + r"{\c&HFFFFFF&}")
                else:
                    parts.append(safe)
            line = " ".join(parts)
            events.append(
                f"Dialogue: 0,{_fmt_ass_time(w_start)},{_fmt_ass_time(w_end)},Default,,0,0,0,,{line}"
            )

    ass_path.write_text(header + "\n".join(events) + "\n", encoding="utf-8")


def _render_clip(
    youtube_url: str,
    output_path: Path,
    ass_path: Path,
    start: float,
    end: float,
    layout: str,
    language: str = "id",
    hook_title: str = "",
    on_progress: Any = None,
) -> None:
    """Download only [start, end] via yt-dlp download_ranges, re-transcribe for exact sync, and render."""
    import yt_dlp

    try:
        ass_rel = ass_path.relative_to(BASE_DIR).as_posix()
    except ValueError:
        ass_rel = ass_path.as_posix().replace(":", "\\:")
    ass_escaped = ass_rel
    duration = max(1.0, end - start)

    hook_filter = ""
    if settings.watermark_text.strip():
        wm = (
            settings.watermark_text.strip()[:30]
            .replace("\\", "\\\\")
            .replace(":", "\\:")
            .replace("'", "\\'")
        )
        font_opt = ""
        if Path("C:/Windows/Fonts/arial.ttf").exists():
            font_opt = "fontfile='C\\:/Windows/Fonts/arial.ttf':"
        hook_filter = (
            f",drawtext={font_opt}text='{wm}':fontcolor=white@0.35:fontsize=22:"
            "x=w-tw-28:y=36"
        )

    raw_clip = output_path.with_name(f"_raw_{output_path.stem}.mp4")
    try:
        import os

        ffmpeg_exe = ffmpeg_helper.check_available()
        ff_dir = str(Path(ffmpeg_exe).parent)
        if ff_dir not in os.environ.get("PATH", ""):
            os.environ["PATH"] = f"{ff_dir}{os.pathsep}{os.environ.get('PATH', '')}"
        dl_opts = {
            "format": (
                "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/"
                "best[height<=1080][ext=mp4]/best[height<=1080]/"
                "bestvideo[height<=1080]+bestaudio/best"
            ),
            "merge_output_format": "mp4",
            "outtmpl": str(raw_clip),
            "download_ranges": yt_dlp.utils.download_range_func(None, [(start, end)]),
            "force_keyframes_at_cuts": False,
            "ffmpeg_location": ffmpeg_exe,
            "js_runtimes": {"node": {}},
            "remote_components": ["ejs:github"],
            "quiet": True,
            "no_warnings": True,
        }
        cookies_txt = BASE_DIR / "credentials" / "youtube_cookies.txt"
        if cookies_txt.exists():
            dl_opts["cookiefile"] = str(cookies_txt)
        cookie_file = CREDENTIALS_DIR / "cookies_youtube.txt"
        if not cookie_file.exists():
            cookie_file = CREDENTIALS_DIR / "cookies.txt"
        if cookie_file.exists():
            dl_opts["cookiefile"] = str(cookie_file)
        with yt_dlp.YoutubeDL(dl_opts) as ydl:
            ydl.download([youtube_url])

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
                elif on_progress:
                    on_progress(f"Groq sync gagal ({resp.status_code})")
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

        args = [
            "-i",
            str(raw_clip),
            *filter_args,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "23",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
            str(output_path),
        ]
        ffmpeg_helper.run(args, on_progress=on_progress)
    finally:
        raw_clip.unlink(missing_ok=True)


def _extract_video_id(url: str) -> str | None:
    m = re.search(r"(?:v=|youtu\.be/|/live/|/shorts/)([a-zA-Z0-9_-]{11})", url)
    return m.group(1) if m else None


def run(input_data: dict[str, Any], job: Job) -> dict[str, Any]:
    url = str(input_data.get("url") or "").strip()
    if not url:
        raise ValueError("Link video YouTube wajib diisi.")

    num_clips = int(input_data.get("num_clips") or 5)
    target_duration = float(input_data.get("target_duration") or 30)
    language = str(input_data.get("language") or "id")
    layout = str(input_data.get("layout") or "blur")

    temp_audio: Path | None = None
    try:
        vid_id = _extract_video_id(url)
        cache_dir = settings.output_dir / "_cache"
        cache_file = cache_dir / f"{vid_id}.json" if vid_id else None

        if cache_file and cache_file.exists():
            job.update(45, "Memakai transkrip lokal dari cache (hemat kuota & cepat)...")
            cached = json.loads(cache_file.read_text(encoding="utf-8"))
            video_duration = float(cached["video_duration"])
            yt_title = cached.get("yt_title", "")
            yt_uploader = cached.get("yt_uploader", "")
            sentences = cached["sentences"]
            words = cached["words"]
            if yt_title:
                job.input_data["source_title"] = (
                    f"{yt_title} — {yt_uploader}" if yt_uploader else yt_title
                )
                job._persist()
        else:
            job.update(10, "Mengambil info & subtitle YouTube...")
            video_url, audio_url, video_duration, yt_title, yt_uploader = _get_stream_urls(url)
            if yt_title:
                job.input_data["source_title"] = (
                    f"{yt_title} — {yt_uploader}" if yt_uploader else yt_title
                )
                job._persist()

            subs = _fetch_youtube_subtitles(url, job.output_dir, language)
            if subs is not None:
                sentences, words = subs
                job.update(45, "Subtitle YouTube ditemukan (skip Whisper)!")
            else:
                job.update(30, "Subtitle tidak ada, mentranskrip dengan faster-whisper...")
                sentences, words, temp_audio = _transcribe_from_stream(
                    url, job.output_dir, language
                )
            if cache_file:
                cache_dir.mkdir(parents=True, exist_ok=True)
                cache_file.write_text(
                    json.dumps(
                        {
                            "video_duration": video_duration,
                            "yt_title": yt_title,
                            "yt_uploader": yt_uploader,
                            "sentences": sentences,
                            "words": words,
                        },
                        ensure_ascii=False,
                    ),
                    encoding="utf-8",
                )

        job.update(55, "Memilih segmen terbaik dengan LLM...")
        segments = _select_segments(
            sentences, num_clips, target_duration, video_duration
        )

        videos: list[dict[str, Any]] = []
        total = len(segments)
        for idx, seg in enumerate(segments, start=1):
            pct = 60 + int((idx - 1) / max(1, total) * 35)
            job.update(pct, f"Merender klip {idx}/{total} (streaming segmen)...")

            ass_path = job.output_dir / f"clip_{idx}.ass"
            _write_ass_subtitles(words, seg["start"], seg["end"], ass_path)

            clip_filename = f"clip_{idx}.mp4"
            clip_path = job.output_dir / clip_filename
            _render_clip(
                youtube_url=url,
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

        job.update(98, "Menyelesaikan semua klip...")
        return {"videos": videos}
    finally:
        if temp_audio and temp_audio.exists():
            temp_audio.unlink(missing_ok=True)
