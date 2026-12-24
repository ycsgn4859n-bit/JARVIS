# JARVIS OS 7.4 — strömmande AI-röst

JARVIS behåller sin befintliga OpenAI Realtime-modell och Cedar-röst. Efter att chattsvaret har kommit börjar rösten genereras, men appen behöver inte vänta på en färdig ljudfil.

* `POST /api/speech/stream` skickar ljuddelar som NDJSON med base64-kodad mono PCM, 24 kHz. En uttrycklig slutmarkering skiljer fullständigt ljud från avbrutna anslutningar.
* Web Audio köar delarna i ordning. Ett startbuffert på cirka 200 ms minskar hack. Samtalsläge lyssnar vidare först när ljudet är färdigspelat.
* När ljudet avbryts stoppas och kopplas alla köade ljudkällor bort. Om strömmen går sönder innan uppspelning börjar provas reservrösten. En avbruten del av ett svar spelas inte upp från början igen.
* Den befintliga WAV-motorn behålls för webbläsare utan fungerande strömmande Web Audio. Ingen ny nyckel eller databas behövs. Samma modell och vanliga röstkostnader gäller.
* Nätverkslatens och webbläsarbehörigheter kan fortfarande påverka starttiden. Chattsvaret genereras fortfarande i sin helhet före röststart — detta är strömmande röst, inte strömmande AI-text.

Testa i appen med en längre fråga; statusen ska visa **JARVIS TALAR // AI STREAM**. Automatiska lokala tester: `node tests/voice-stream.cjs`, `python tests/test_voice_stream.py`, `node tests/live-voice.cjs`.
