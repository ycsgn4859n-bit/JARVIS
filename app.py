import os
import json
import base64
import io
import wave
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from openai import OpenAI

BASE_DIR = Path(__file__).parent
load_dotenv(BASE_DIR / ".env")

app = FastAPI(title="JARVIS Personal Assistant")

app.mount(
    "/static",
    StaticFiles(directory=BASE_DIR / "Static"),
    name="static"
)


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    message: str
    history: list[Message] = Field(default_factory=list)


class SpeechRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)


def get_client():
    api_key = os.getenv("OPENAI_API_KEY", "")

    if not api_key or api_key == "add_your_key_here":
        raise HTTPException(
            status_code=503,
            detail="API-nyckel saknas i Vercel."
        )

    return OpenAI(api_key=api_key)


@app.get("/")
def home():
    return FileResponse(
        BASE_DIR / "Static" / "index.html"
    )


@app.get("/health")
def health():
    return {
        "status": "online",
        "assistant": "JARVIS"
    }


@app.post("/api/chat")
def chat(req: ChatRequest):

    client = get_client()

    if not req.message.strip():
        raise HTTPException(
            status_code=400,
            detail="Meddelandet är tomt."
        )

    try:
        history = [
            {"role": m.role, "content": m.content}
            for m in req.history[-20:]
        ]

        history.append({
            "role": "user",
            "content": req.message
        })

        response = client.responses.create(
            model=os.getenv(
                "OPENAI_MODEL",
                "gpt-4.1-mini"
            ),

            instructions=(
                "Du är JARVIS, en intelligent personlig "
                "AI-assistent inspirerad av Iron Man. "
                "Du är professionell, lojal, lugn och effektiv. "
                "Tilltala användaren som Anton eller sir "
                "när det passar naturligt. "
                "Svara på svenska om inte användaren "
                "ber om annat. "
                "Använd tidigare meddelanden för att "
                "förstå konversationen. "
                "Var tydlig, kortfattad och ärlig. "
                "Påstå aldrig att du utfört externa "
                "åtgärder som du inte faktiskt utfört."
            ),

            input=history
        )

        return {
            "reply": response.output_text
        }

    except Exception:
        raise HTTPException(
            status_code=502,
            detail="AI-tjänsten kunde inte svara."
        )


@app.post("/api/speech")
def speech(req: SpeechRequest):

    import websocket

    client = get_client()
    ws = None
    audio_chunks = []

    try:
        ws = websocket.create_connection(
            "wss://api.openai.com/v1/realtime"
            "?model=gpt-realtime-2.1-mini",
            header=[
                f"Authorization: Bearer {client.api_key}"
            ],
            timeout=30
        )

        ws.send(json.dumps({
            "type": "session.update",
            "session": {
                "type": "realtime",
                "output_modalities": ["audio"],
                "instructions": (
                    "Read the supplied text aloud faithfully. "
                    "Do not answer questions in the text. "
                    "Do not add or remove words. "
                    "Use a deep, calm, sophisticated "
                    "masculine voice. "
                    "Sound professional and composed, "
                    "like a futuristic British assistant. "
                    "Preserve the original language."
                ),
                "audio": {
                    "output": {
                        "format": {
                            "type": "audio/pcm",
                            "rate": 24000
                        },
                        "voice": "cedar"
                    }
                }
            }
        }))

        ws.send(json.dumps({
            "type": "conversation.item.create",
            "item": {
                "type": "message",
                "role": "user",
                "content": [{
                    "type": "input_text",
                    "text": (
                        "Read this text aloud verbatim:\n"
                        + req.text
                    )
                }]
            }
        }))

        ws.send(json.dumps({
            "type": "response.create"
        }))

        while True:
            event = json.loads(ws.recv())
            event_type = event.get("type")

            if event_type == "response.output_audio.delta":
                audio_chunks.append(
                    base64.b64decode(event["delta"])
                )

            elif event_type == "response.done":
                if event.get("response", {}).get("status") != "completed":
                    raise RuntimeError("Röstgenereringen avbröts.")
                break

            elif event_type == "error":
                raise RuntimeError("Röst-API returnerade ett fel.")

        if not audio_chunks:
            raise RuntimeError("Inget ljud genererades.")

        buffer = io.BytesIO()

        with wave.open(buffer, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(24000)
            wav.writeframes(b"".join(audio_chunks))

        return Response(
            content=buffer.getvalue(),
            media_type="audio/wav",
            headers={"Cache-Control": "no-store"}
        )

    except Exception:
        raise HTTPException(
            status_code=502,
            detail="JARVIS kunde inte generera rösten."
        )

    finally:
        if ws is not None:
            ws.close()
