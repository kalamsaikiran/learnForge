@echo off
echo ======================================
echo   LearnForge Setup (Windows)
echo ======================================

echo.
echo [1/3] Checking Ollama...
where ollama >nul 2>&1
if %errorlevel% neq 0 (
    echo Ollama not found. Please install from: https://ollama.ai/download
    echo Then run: ollama pull llama3
    pause
    exit /b 1
) else (
    echo Ollama found. Pulling llama3...
    start /b ollama pull llama3
)

echo.
echo [2/3] Backend...
cd backend
python -m venv venv
call venv\Scripts\activate
pip install --upgrade pip -q
pip install -r requirements.txt -q
if not exist .env copy .env.example .env
call venv\Scripts\deactivate
cd ..

echo.
echo [3/3] Frontend...
cd frontend && npm install --silent && cd ..

echo.
echo ======================================
echo   Start LearnForge:
echo   Terminal 1: ollama serve
echo   Terminal 2: cd backend ^&^& venv\Scripts\activate ^&^& python main.py
echo   Terminal 3: cd frontend ^&^& npm run dev
echo   Open: http://localhost:3000
echo ======================================
pause
