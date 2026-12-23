import os
from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from openai import OpenAI

BASE_DIR = Path(__file__).parent
load_dotenv(BASE_DIR / ".env")

app = FastAPI(title="JARVIS Personal Assistant")

app.mount("/static", StaticFiles(directory=BASE_DIR / "Static"), name="static")

class ChatRequest(BaseModel):
    message: str

@app.get("/")
def home():
    return FileResponse(BASE_DIR / "Static" / "index.html")

@app.get("/health")
def health():
    return {"status": "online", "assistant": "JARVIS"}

@app.post("/api/chat")
def chat(req: ChatRequest):
    api_key = os.getenv("OPENAI_API_KEY", "")

    if not api_key or api_key == "add_your_key_here":
        raise HTTPException(
            status_code=503,
            detail="API-nyckel saknas i Vercel."
        )

    if not req.message.strip():
        raise HTTPException(
            status_code=400,
            detail="Meddelandet är tomt."
        )

    try:
        client = OpenAI(api_key=api_key)

        response = client.responses.create(
            model=os.getenv("OPENAI_MODEL", "gpt-4.1-mini"),
            instructions=(
                "Du är JARVIS, en professionell, lugn och effektiv personlig AI-assistent. "
                "Svara alltid på svenska om inte användaren ber om annat. "
                "Var tydlig, kortfattad och ärlig om begränsningar. "
                "Utför aldrig externa åtgärder eller påstå att du gjort något utan ett uttryckligt, "
                "säkert verktyg och nödvändigt godkännande."
            ),
            input=req.message,
        )

        return {"reply": response.output_text}

    except Exception:
        raise HTTPException(
            status_code=502,
            detail="AI-tjänsten kunde inte svara."
        )
