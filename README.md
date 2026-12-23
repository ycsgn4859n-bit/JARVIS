# JARVIS Starter

A cross-platform PWA starter for a Swedish personal AI assistant.

## Included
- Responsive dark JARVIS-style interface
- Installable PWA manifest and service worker
- Swedish voice output using the browser's speech synthesis
- Optional browser speech recognition where supported
- Chat UI connected to a local FastAPI backend
- API key kept on the server, never in browser code

## Requirements
- Python 3.11+
- An OpenAI API key

## Run locally

```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Add your API key to .env
uvicorn app:app --reload
```

Open http://127.0.0.1:8000

## Notes
- The browser speech recognition feature depends on browser support and permissions. If unavailable, type messages and use the read-aloud button.
- This starter intentionally does not allow unrestricted computer control. Add specific, permission-checked tools one at a time.
- Before exposing the app outside your own computer, add authentication, HTTPS, rate limits, and secure deployment settings.
