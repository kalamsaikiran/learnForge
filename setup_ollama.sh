#!/bin/bash
# setup_ollama.sh – Install Ollama and pull Llama 3

set -e

echo "============================================"
echo "  LearnForge – Ollama / Llama 3 Setup"
echo "============================================"
echo ""

# ── Check OS ──────────────────────────────────────────────────────────
OS="$(uname -s)"

# ── Check if Ollama already installed ────────────────────────────────
if command -v ollama &>/dev/null; then
    echo "[✓] Ollama already installed: $(ollama --version 2>/dev/null || echo 'installed')"
else
    echo "[1] Installing Ollama…"
    if [ "$OS" = "Darwin" ]; then
        if command -v brew &>/dev/null; then
            brew install ollama
        else
            echo "    Homebrew not found. Download from https://ollama.com/download"
            exit 1
        fi
    elif [ "$OS" = "Linux" ]; then
        curl -fsSL https://ollama.com/install.sh | sh
    else
        echo "    Windows: download from https://ollama.com/download/windows"
        exit 0
    fi
    echo "[✓] Ollama installed"
fi

# ── Start Ollama server ───────────────────────────────────────────────
echo ""
echo "[2] Starting Ollama server…"
if pgrep -x "ollama" > /dev/null 2>&1; then
    echo "[✓] Ollama server already running"
else
    ollama serve &>/dev/null &
    sleep 3
    echo "[✓] Ollama server started"
fi

# ── Pull Llama 3 ──────────────────────────────────────────────────────
echo ""
echo "[3] Pulling Llama 3 model (4.7 GB — this may take several minutes)…"
ollama pull llama3
echo "[✓] Llama 3 ready"

# ── Verify ────────────────────────────────────────────────────────────
echo ""
echo "[4] Verifying…"
MODELS=$(ollama list 2>/dev/null)
if echo "$MODELS" | grep -q "llama3"; then
    echo "[✓] Llama 3 confirmed available"
    echo ""
    echo "============================================"
    echo "  Ollama + Llama 3 ready!"
    echo "  Now start the backend: python main.py"
    echo "============================================"
else
    echo "[!] Llama 3 not found in model list."
    echo "    Try manually: ollama pull llama3"
fi
