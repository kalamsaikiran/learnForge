# LearnForge — Intelligent Multimodal Learning Assistant

AI-powered learning platform that processes documents and videos into structured outputs.

## LLM Stack

| Component | Model | Purpose |
|-----------|-------|---------|
| **Primary LLM** | Llama 3 via Ollama | Summarization, topic extraction, Q&A, flashcards, mindmap |
| **Fallback** | BART (facebook/bart-large-cnn) | Summarization when Ollama unavailable |
| **Embeddings** | sentence-transformers/all-MiniLM-L6-v2 | Concept graph semantic similarity |
| **Transcription** | OpenAI Whisper (base) | Video/audio transcription |
| **Topic retrieval** | TF-IDF cosine scoring | Topic-specific sentence extraction (before LLM pass) |

## Quick Start

### 1. Install Ollama + Llama 3

```bash
# Install Ollama: https://ollama.com/download
# macOS:
brew install ollama

# Linux:
curl -fsSL https://ollama.com/install.sh | sh

# Pull Llama 3 (4.7 GB)
ollama pull llama3

# Start Ollama server
ollama serve
```

### 2. Setup Project

```bash
cd learnforge2
chmod +x setup.sh && ./setup.sh
# Windows: setup.bat
```

### 3. Run

```bash
# Terminal 1 (backend)
cd backend && source venv/bin/activate && python main.py

# Terminal 2 (frontend)
cd frontend && npm run dev
```

Open: http://localhost:3000  
API docs: http://localhost:8000/docs  
Model status: http://localhost:8000/models/status  
Ollama check: http://localhost:8000/ollama/status

## Architecture

```
Upload → Extract (PDF/DOCX/PPTX/TXT) → Chunk (adaptive)
                                              ↓
                         Llama 3 (Ollama) ←──┤
                                 ↓            ↓
                         Summarize      Generate Q/A
                         Topic Summary  Flashcards
                         Mindmap        Concept Graph
                                              ↓
                         sentence-transformers (embeddings)
                         Whisper (video transcription)
```

## Chunked Processing

Large documents (100+ pages) are processed with map-reduce:
- Split into chunks of ~5,500 words (Llama 3's safe context window)
- Each chunk summarized independently
- Chunk summaries combined with a reduce prompt
- Final output deduplication removes repeated sentences

## Fallback Behavior

If Ollama is not running:
- Summarization → BART (facebook/bart-large-cnn)
- Questions → Definition-pattern extraction + concept questions
- Flashcards → Definition-pattern cards
- Mindmap → Statistical noun-phrase extraction
- Concept graph → sentence-transformers (always works)

## Requirements

- Python 3.10+
- Node.js 18+
- Ollama + Llama 3 (recommended) OR PyTorch for BART fallback
- ffmpeg (for video): `sudo apt install ffmpeg` / `brew install ffmpeg`

## API

| Endpoint | Description |
|----------|-------------|
| `POST /api/upload` | Upload files (multi-file) |
| `GET  /models/status` | Model availability status |
| `GET  /ollama/status` | Quick Ollama health check |
| `POST /api/summarize/full` | Full document summary |
| `POST /api/summarize/topic` | Topic-specific TF-IDF summary |
| `POST /api/questions` | Generate MCQ + descriptive |
| `POST /api/flashcards` | Generate flashcards |
| `POST /api/mindmap` | Generate hierarchical mindmap |
| `POST /api/concept-links` | Build semantic concept graph |
| `POST /api/video` | Process video URL (Whisper) |
