"""Stream the existing Cedar Realtime voice without assembling a full WAV."""
import asyncio
import json
from websockets.asyncio.client import connect

REALTIME_URL = "wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini"


def speech_events(text):
    return [
        {"type": "session.update", "session": {
            "type": "realtime", "output_modalities": ["audio"],
            "instructions": (
                "Read the supplied text aloud faithfully. "
                "Do not answer questions in the text. "
                "Do not add or remove words. "
                "Use a deep, calm, sophisticated masculine voice. "
                "Sound professional and composed, "
                "like a futuristic British assistant. Preserve the original language."
            ),
            "audio": {"output": {"format": {"type": "audio/pcm", "rate": 24000}, "voice": "cedar"}},
        }},
        {"type": "conversation.item.create", "item": {
            "type": "message", "role": "user",
            "content": [{"type": "input_text", "text": "Read this text aloud verbatim:\n" + text}],
        }},
        {"type": "response.create"},
    ]


def frame(value):
    return (json.dumps(value, separators=(",", ":"), ensure_ascii=True) + "\n").encode()


async def stream_audio(text, api_key):
    """Emit one NDJSON frame per upstream audio delta. Explicit completion distinguishes truncation."""
    got_audio = False
    try:
        # Async context manager closes upstream on disconnect/cancellation.
        async with asyncio.timeout(180):
            async with connect(
                REALTIME_URL, additional_headers={"Authorization": f"Bearer {api_key}"},
                open_timeout=10, close_timeout=2, max_size=2**20, compression=None
            ) as ws:
                for event in speech_events(text):
                    await ws.send(json.dumps(event))
                while True:
                    event = json.loads(await asyncio.wait_for(ws.recv(), timeout=30))
                    kind = event.get("type")
                    if kind == "response.output_audio.delta":
                        delta = event.get("delta")
                        if isinstance(delta, str) and delta:
                            got_audio = True
                            yield frame({"audio": delta})
                    elif kind == "response.done":
                        if event.get("response", {}).get("status") != "completed" or not got_audio:
                            raise RuntimeError("Incomplete audio")
                        yield frame({"done": True})
                        return
                    elif kind == "error":
                        raise RuntimeError("Upstream audio error")
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        # Never put API details or private credentials into client events.
        print("JARVIS STREAM ERROR:", type(exc).__name__)
        yield frame({"error": "AI-röstströmmen kunde inte slutföras."})
