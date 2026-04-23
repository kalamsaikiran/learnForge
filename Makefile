.PHONY: setup backend frontend test lint clean docker

# ── Setup ──────────────────────────────────────────────────────────
setup:
	@echo "Setting up LearnForge v2..."
	cd backend && python3 -m venv venv && \
		. venv/bin/activate && \
		pip install --upgrade pip -q && \
		pip install -r requirements.txt -q && \
		[ -f .env ] || cp .env.example .env
	cd frontend && npm install --silent
	@echo "Done. Run 'make backend' and 'make frontend' in separate terminals."

# ── Run ───────────────────────────────────────────────────────────
backend:
	cd backend && . venv/bin/activate && python main.py

frontend:
	cd frontend && npm run dev

# ── Test ──────────────────────────────────────────────────────────
test:
	cd backend && . venv/bin/activate && python -m pytest tests/ -v

test-fast:
	cd backend && . venv/bin/activate && python -m pytest tests/ -v -k "not embed"

# ── Lint ──────────────────────────────────────────────────────────
lint:
	cd backend && . venv/bin/activate && python -m flake8 . --max-line-length=120 --exclude=venv,__pycache__

# ── Build ─────────────────────────────────────────────────────────
build-frontend:
	cd frontend && npm run build

# ── Docker ────────────────────────────────────────────────────────
docker:
	docker-compose up --build

docker-down:
	docker-compose down

# ── Clean ─────────────────────────────────────────────────────────
clean:
	find . -name "__pycache__" -type d -exec rm -rf {} + 2>/dev/null || true
	find . -name "*.pyc" -delete 2>/dev/null || true
	rm -f backend/learnforge.db
	rm -rf frontend/dist
	@echo "Cleaned."

clean-models:
	rm -rf ~/.cache/huggingface
	@echo "Model cache cleared. Models will re-download on next run."
