@echo off
echo ============================================
echo   LearnForge -- Ollama / Llama 3 Setup
echo ============================================
echo.
echo Ollama for Windows must be downloaded manually.
echo.
echo Steps:
echo   1. Download Ollama: https://ollama.com/download/windows
echo   2. Install and run OllamaSetup.exe
echo   3. Open a new terminal and run:
echo      ollama pull llama3
echo   4. Start the backend:
echo      cd backend
echo      venv\Scripts\activate
echo      python main.py
echo.
echo After setup, verify at: http://localhost:8000/ollama/status
echo ============================================
pause
