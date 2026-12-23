import os
from pathlib import Path
from typing import Literal
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from openai import OpenAI

BASE_DIR = Path(__file__).parent
load_dotenv(BASE_DIR / ".env")

app = FastAPI(title="JARVIS Personal Assistant")

app.mount("/static", StaticFiles(directory=BASE_DIR / "Static"), name="static")

class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str

class ChatRequest(BaseModel):
    message: str
    history: list[Message] = Field(default_factory=list)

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

        history = [
            {"role": m.role, "content": m.content}
            for m in req.history[-20:]
        ]

        history.append({
            "role": "user",
            "content": req.message
        })

        response = client.responses.create(
            model=os.getenv("OPENAI_MODEL", "gpt-4.1-mini"),
            instructions=(
                "Du är JARVIS, en intelligent personlig AI-assistent inspirerad av Iron Man. "
                "Du är professionell, lojal, lugn och effektiv. "
                "Svara på svenska om inte användaren ber om annat. "
                "Använd tidigare meddelanden för att förstå konversationen. "
                "Var tydlig, kortfattad och ärlig. "
                "Påstå aldrig att du utfört externa åtgärder som du inte faktiskt utfört."
            ),
            input=history,
        )

        return {"reply": response.output_text}

    except Exception:
        raise HTTPException(
            status_code=502,
            detail="AI-tjänsten kunde inte svara."
        )
