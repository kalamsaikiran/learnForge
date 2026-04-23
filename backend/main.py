import uvicorn, logging, os
from dotenv import load_dotenv
load_dotenv(override=True)

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from api import upload, documents, summarize, questions, flashcards, mindmap, concepts, video
from db.database import init_db
from core.model_loader import preload_all, get_status

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger(__name__)

app = FastAPI(
    title="LearnForge API",
    description="Intelligent Multimodal Learning Assistant — Llama 3 + sentence-transformers + Whisper",
    version="3.0.0",
)

app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:3001", "http://localhost:5173", "*"],
    allow_credentials=True, allow_methods=["*"], allow_headers=["*"],
)

os.makedirs("uploads", exist_ok=True)
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")

for router, tag in [
    (upload.router,     "Upload"),
    (documents.router,  "Documents"),
    (summarize.router,  "Summarize"),
    (questions.router,  "Questions"),
    (flashcards.router, "Flashcards"),
    (mindmap.router,    "Mindmap"),
    (concepts.router,   "Concepts"),
    (video.router,      "Video"),
]:
    app.include_router(router, prefix="/api", tags=[tag])


@app.on_event("startup")
async def startup():
    init_db()
    logger.info("Database ready.")
    preload_all(background=True)
    logger.info("LearnForge API started on http://0.0.0.0:8000")


@app.get("/")
async def root():
    return {"message": "LearnForge API", "docs": "/docs", "models": "/models/status"}


@app.get("/health")
async def health():
    return {"status": "healthy", "version": "3.0.0"}


@app.get("/models/status")
async def models_status():
    """Check which models are loaded and ready."""
    from core.ollama_client import is_available, get_model
    ollama_ok = is_available()
    return {
        "models": get_status(),
        "ollama": {
            "available": ollama_ok,
            "model": get_model() if ollama_ok else None,
            "url": "http://localhost:11434",
            "setup": "ollama pull llama3" if not ollama_ok else "ready",
        }
    }


@app.get("/ollama/status")
async def ollama_status():
    """Quick Ollama health check."""
    from core.ollama_client import is_available, get_model, reset
    reset()
    ok = is_available(force_check=True)
    return {
        "available": ok,
        "model": get_model() if ok else None,
        "message": "Llama 3 ready" if ok else "Run: ollama pull llama3",
    }


if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=int(os.getenv("PORT", 8000)),
        reload=True,
        log_level=os.getenv("LOG_LEVEL", "info").lower(),
        timeout_keep_alive=120,
    )
