#!/bin/bash
set -e

echo "======================================"
echo "  LearnForge Setup"
echo "======================================"

command -v python3 >/dev/null 2>&1 || { echo "ERROR: Python 3.10+ required"; exit 1; }
command -v node    >/dev/null 2>&1 || { echo "ERROR: Node.js 18+ required"; exit 1; }
command -v ffmpeg  >/dev/null 2>&1 || echo "WARNING: ffmpeg not found (video disabled). Install: sudo apt install ffmpeg"

echo ""
echo "╔══════════════════════════════════════╗"
echo "║  Step 1: Install Ollama + Llama 3    ║"
echo "╚══════════════════════════════════════╝"
if command -v ollama >/dev/null 2>&1; then
    echo "✓ Ollama already installed"
else
    echo "Installing Ollama..."
    curl -fsSL https://ollama.ai/install.sh | sh
fi

echo ""
echo "Pulling Llama 3 model (this downloads ~4.7GB once)..."
ollama pull llama3 &
OLLAMA_PID=$!
echo "  Model download started in background (PID: $OLLAMA_PID)"
echo "  You can run 'ollama list' to check when it's ready"

echo ""
echo "╔══════════════════════════════════════╗"
echo "║  Step 2: Python backend              ║"
echo "╚══════════════════════════════════════╝"
cd backend
python3 -m venv venv
source venv/bin/activate
pip install --upgrade pip -q
pip install -r requirements.txt -q
[ -f .env ] || cp .env.example .env
deactivate
cd ..

echo ""
echo "╔══════════════════════════════════════╗"
echo "║  Step 3: Node frontend               ║"
echo "╚══════════════════════════════════════╝"
cd frontend && npm install --silent && cd ..

echo ""
echo "======================================"
echo "  Setup complete!"
echo ""
echo "  To start LearnForge:"
echo ""
echo "  Terminal 1 (Ollama):   ollama serve"
echo "  Terminal 2 (Backend):  cd backend && source venv/bin/activate && python main.py"
echo "  Terminal 3 (Frontend): cd frontend && npm run dev"
echo ""
echo "  Open: http://localhost:3000"
echo "  API:  http://localhost:8000/docs"
echo "  Model check: http://localhost:8000/models/status"
echo "======================================"
