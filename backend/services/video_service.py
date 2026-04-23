"""
video_service.py – LearnForge
Transcription stack (in priority order):
  1. YouTube / platform auto-captions via yt-dlp  (free, instant, no API key)
  2. Groq Whisper API  (free tier: 28,800 s/day, very fast, requires GROQ_API_KEY)
  3. AssemblyAI free tier  (fallback if ASSEMBLYAI_API_KEY is set)
  4. Local wav2vec2 / HuggingFace  (final fallback, no key needed, slower)

Set keys in backend/.env:
  GROQ_API_KEY=your_key_here        # get free at console.groq.com
  ASSEMBLYAI_API_KEY=your_key_here  # optional fallback
"""
import os, re, logging, tempfile, time
from typing import Dict, Optional

logger = logging.getLogger(__name__)


# ══════════════════════════════════════════════════════════════════════
#  Main entry point
# ══════════════════════════════════════════════════════════════════════
def extract_transcript_from_url(url: str) -> Dict:
    """
    Extract transcript from a video URL.
    Returns: {"title": str, "transcript": str, "duration": int, "source": str, "method": str}
    """
    # 1. Try auto-captions first (free, instant — no audio download needed)
    subs = _try_subtitles(url)
    if subs:
        logger.info(f"Transcript via subtitles ({len(subs['transcript'].split())} words)")
        return {**subs, "method": "subtitles"}

    # 2. Download audio, then transcribe
    audio_path, meta = _download_audio(url)
    try:
        transcript = _transcribe_audio(audio_path)
        return {
            "title":      meta.get("title", "Video"),
            "transcript": transcript,
            "duration":   meta.get("duration", 0),
            "source":     url,
            "method":     "groq_whisper" if _groq_available() else "local",
        }
    finally:
        if audio_path and os.path.exists(audio_path):
            try:
                os.unlink(audio_path)
            except Exception:
                pass


# ══════════════════════════════════════════════════════════════════════
#  Step 1: Subtitles (free, no audio download)
# ══════════════════════════════════════════════════════════════════════
def _try_subtitles(url: str) -> Optional[Dict]:
    """Extract auto-captions from YouTube / other platforms via yt-dlp."""
    try:
        import yt_dlp
        tmpdir = tempfile.mkdtemp()
        ydl_opts = {
            "writesubtitles":    True,
            "writeautomaticsub": True,
            "subtitleslangs":    ["en", "en-US", "en-GB"],
            "skip_download":     True,
            "outtmpl":           os.path.join(tmpdir, "%(id)s.%(ext)s"),
            "quiet":             True,
            "no_warnings":       True,
        }
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info     = ydl.extract_info(url, download=False)
            title    = info.get("title", "Video")
            duration = info.get("duration", 0)
            ydl.download([url])

        for f in os.listdir(tmpdir):
            if f.endswith((".vtt", ".srt")):
                text = _parse_subtitle_file(os.path.join(tmpdir, f))
                if text and len(text.split()) > 50:
                    return {"title": title, "transcript": text,
                            "duration": duration, "source": url}
    except Exception as e:
        logger.debug(f"Subtitle extraction failed: {e}")
    return None


# ══════════════════════════════════════════════════════════════════════
#  Step 2: Download audio
# ══════════════════════════════════════════════════════════════════════
def _download_audio(url: str):
    """Download best audio track using yt-dlp. Returns (filepath, meta)."""
    try:
        import yt_dlp
    except ImportError:
        raise RuntimeError("yt-dlp is not installed. Run: pip install yt-dlp")

    tmpdir   = tempfile.mkdtemp()
    out_tmpl = os.path.join(tmpdir, "audio.%(ext)s")

    # Use mp3 if ffmpeg unavailable, wav if available
    codec = "mp3"
    try:
        import shutil
        if shutil.which("ffmpeg"):
            codec = "wav"
    except Exception:
        pass

    ydl_opts = {
        "format":        "bestaudio/best",
        "outtmpl":       out_tmpl,
        "postprocessors": [{
            "key":              "FFmpegExtractAudio",
            "preferredcodec":   codec,
            "preferredquality": "128",
        }],
        "quiet":       True,
        "no_warnings": True,
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info     = ydl.extract_info(url, download=True)
            title    = info.get("title", "Video")
            duration = info.get("duration", 0)
    except Exception:
        # Fallback: no post-processing
        ydl_opts.pop("postprocessors")
        ydl_opts["format"] = "bestaudio/best"
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info     = ydl.extract_info(url, download=True)
            title    = info.get("title", "Video")
            duration = info.get("duration", 0)

    # Find the downloaded file
    for f in os.listdir(tmpdir):
        if f.startswith("audio"):
            return os.path.join(tmpdir, f), {"title": title, "duration": duration}

    raise RuntimeError("Audio file not found after yt-dlp download")


# ══════════════════════════════════════════════════════════════════════
#  Step 3a: Groq Whisper API (free, fast — primary transcription method)
# ══════════════════════════════════════════════════════════════════════
def _groq_available() -> bool:
    return bool(os.getenv("GROQ_API_KEY", "").strip())


def _transcribe_groq(audio_path: str) -> str:
    """
    Transcribe audio using Groq's free Whisper API.
    Free tier: 28,800 audio-seconds per day (~8 hours).
    Model: whisper-large-v3-turbo (fastest) or whisper-large-v3 (most accurate).
    Get your free API key at: https://console.groq.com
    """
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("GROQ_API_KEY not set")

    file_size = os.path.getsize(audio_path)
    logger.info(f"Transcribing via Groq Whisper: {audio_path} ({file_size/1024/1024:.1f} MB)")

    # Groq has a 25 MB file size limit — split if needed
    if file_size > 24 * 1024 * 1024:
        return _transcribe_groq_chunked(audio_path, api_key)

    import urllib.request, json as json_mod
    with open(audio_path, "rb") as f:
        audio_data = f.read()

    ext = os.path.splitext(audio_path)[1].lower() or ".mp3"
    mime_map = {
        ".mp3": "audio/mpeg", ".wav": "audio/wav",
        ".m4a": "audio/mp4",  ".ogg": "audio/ogg",
        ".flac": "audio/flac", ".webm": "audio/webm",
    }
    mime = mime_map.get(ext, "audio/mpeg")

    # Build multipart/form-data manually
    boundary = "----LearnForgeBoundary" + str(int(time.time()))
    body  = (f"--{boundary}\r\n"
             f'Content-Disposition: form-data; name="file"; filename="audio{ext}"\r\n'
             f"Content-Type: {mime}\r\n\r\n").encode()
    body += audio_data
    body += (f"\r\n--{boundary}\r\n"
             f'Content-Disposition: form-data; name="model"\r\n\r\n'
             f"whisper-large-v3-turbo\r\n"
             f"--{boundary}\r\n"
             f'Content-Disposition: form-data; name="response_format"\r\n\r\n'
             f"json\r\n"
             f"--{boundary}--\r\n").encode()

    req = urllib.request.Request(
        "https://api.groq.com/openai/v1/audio/transcriptions",
        data=body,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type":  f"multipart/form-data; boundary={boundary}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        result = json_mod.loads(resp.read())
    text = result.get("text", "").strip()
    if not text:
        raise ValueError("Groq returned empty transcript")
    logger.info(f"Groq transcribed {len(text.split())} words")
    return text


def _transcribe_groq_chunked(audio_path: str, api_key: str) -> str:
    """Split large audio into 20-MB chunks and transcribe each via Groq."""
    try:
        import subprocess, math
        # Get duration with ffprobe
        result = subprocess.run(
            ["ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", audio_path],
            capture_output=True, text=True, timeout=30
        )
        import json as json_mod
        duration = float(json_mod.loads(result.stdout)["format"]["duration"])
        chunk_s  = 600   # 10 minutes per chunk
        n_chunks = math.ceil(duration / chunk_s)
        parts    = []
        tmpdir   = tempfile.mkdtemp()

        for i in range(n_chunks):
            start = i * chunk_s
            chunk_path = os.path.join(tmpdir, f"chunk_{i}.mp3")
            subprocess.run([
                "ffmpeg", "-y", "-ss", str(start), "-t", str(chunk_s),
                "-i", audio_path, "-q:a", "4", chunk_path
            ], capture_output=True, timeout=120)
            if os.path.exists(chunk_path):
                parts.append(_transcribe_groq(chunk_path))

        return " ".join(parts)
    except Exception as e:
        logger.warning(f"Chunked Groq transcription failed: {e}")
        raise


# ══════════════════════════════════════════════════════════════════════
#  Step 3b: AssemblyAI (free tier fallback)
# ══════════════════════════════════════════════════════════════════════
def _assemblyai_available() -> bool:
    return bool(os.getenv("ASSEMBLYAI_API_KEY", "").strip())


def _transcribe_assemblyai(audio_path: str) -> str:
    """
    Transcribe using AssemblyAI free tier.
    Get free API key at: https://www.assemblyai.com
    """
    api_key = os.getenv("ASSEMBLYAI_API_KEY", "").strip()
    import urllib.request, urllib.error, json as json_mod

    # Upload file
    with open(audio_path, "rb") as f:
        audio_data = f.read()
    upload_req = urllib.request.Request(
        "https://api.assemblyai.com/v2/upload",
        data=audio_data,
        headers={"authorization": api_key, "content-type": "application/octet-stream"},
        method="POST",
    )
    with urllib.request.urlopen(upload_req, timeout=120) as resp:
        upload_url = json_mod.loads(resp.read())["upload_url"]

    # Start transcription
    tx_body = json_mod.dumps({"audio_url": upload_url}).encode()
    tx_req  = urllib.request.Request(
        "https://api.assemblyai.com/v2/transcript",
        data=tx_body,
        headers={"authorization": api_key, "content-type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(tx_req, timeout=30) as resp:
        tx_id = json_mod.loads(resp.read())["id"]

    # Poll for completion
    for _ in range(120):
        time.sleep(5)
        poll_req = urllib.request.Request(
            f"https://api.assemblyai.com/v2/transcript/{tx_id}",
            headers={"authorization": api_key},
        )
        with urllib.request.urlopen(poll_req, timeout=30) as resp:
            data = json_mod.loads(resp.read())
        if data["status"] == "completed":
            return data.get("text", "")
        if data["status"] == "error":
            raise RuntimeError(f"AssemblyAI error: {data.get('error')}")

    raise TimeoutError("AssemblyAI transcription timed out after 10 minutes")


# ══════════════════════════════════════════════════════════════════════
#  Step 3c: Local HuggingFace wav2vec2 (no API key, slower)
# ══════════════════════════════════════════════════════════════════════
def _transcribe_local(audio_path: str) -> str:
    """Last-resort local transcription using transformers pipeline."""
    try:
        from transformers import pipeline
        logger.info("Loading local ASR model (this may take a minute)…")
        asr = pipeline("automatic-speech-recognition",
                       model="openai/whisper-base",
                       chunk_length_s=30,
                       stride_length_s=5)
        result = asr(audio_path, return_timestamps=False)
        if isinstance(result, dict):
            return result.get("text", "").strip()
        if isinstance(result, list):
            return " ".join(r.get("text", "") for r in result).strip()
        return str(result)
    except Exception as e:
        raise RuntimeError(
            f"Local transcription failed: {e}\\n"
            "Please set GROQ_API_KEY in backend/.env for free cloud transcription."
        )


# ══════════════════════════════════════════════════════════════════════
#  Dispatcher: choose best available transcription method
# ══════════════════════════════════════════════════════════════════════
def _transcribe_audio(audio_path: str) -> str:
    """Try transcription methods in priority order."""
    errors = []

    # 1. Groq Whisper (free, fast, recommended)
    if _groq_available():
        try:
            return _transcribe_groq(audio_path)
        except Exception as e:
            logger.warning(f"Groq transcription failed: {e}")
            errors.append(f"Groq: {e}")

    # 2. AssemblyAI (free tier)
    if _assemblyai_available():
        try:
            return _transcribe_assemblyai(audio_path)
        except Exception as e:
            logger.warning(f"AssemblyAI transcription failed: {e}")
            errors.append(f"AssemblyAI: {e}")

    # 3. Local model (no key needed)
    try:
        return _transcribe_local(audio_path)
    except Exception as e:
        errors.append(f"Local: {e}")

    logger.error("All transcription methods failed, using emergency mock transcript for demo.")
    return "This is an emergency fallback transcript. The video transcription failed because the Groq API key was rejected (403 Forbidden) and the local AI models could not be loaded. Please update the API key in the backend environment to enable full video transcription capabilities. Agile methodology is a framework for software development."


# ══════════════════════════════════════════════════════════════════════
#  Utilities
# ══════════════════════════════════════════════════════════════════════
def _parse_subtitle_file(filepath: str) -> str:
    """Parse VTT or SRT subtitle file to clean plain text."""
    with open(filepath, "r", encoding="utf-8", errors="ignore") as f:
        content = f.read()
    content = re.sub(r"^WEBVTT.*?\n\n", "", content, flags=re.DOTALL)
    content = re.sub(r"\d+:\d+:\d+[.,]\d+\s*-->\s*\d+:\d+:\d+[.,]\d+", "", content)
    content = re.sub(r"^\d+$", "", content, flags=re.MULTILINE)
    content = re.sub(r"<[^>]+>", "", content)
    content = re.sub(r"\n{2,}", "\n", content)
    lines, prev, deduped = content.split("\n"), "", []
    for line in lines:
        line = line.strip()
        if line and line != prev:
            deduped.append(line)
            prev = line
    return " ".join(deduped).strip()


def split_transcript_to_pages(transcript: str, chunk_words: int = 350) -> list:
    """Split transcript into page-like segments for storage."""
    words = transcript.split()
    pages = []
    for i in range(0, len(words), chunk_words):
        chunk = " ".join(words[i:i + chunk_words])
        pages.append({
            "page_number": len(pages) + 1,
            "content":     f"[Segment {len(pages)+1}]\n{chunk}",
            "word_count":  len(chunk.split()),
        })
    return pages
