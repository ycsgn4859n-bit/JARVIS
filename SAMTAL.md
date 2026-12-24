# JARVIS OS 7.3 — handsfree-samtal

Starta med knappen **STARTA SAMTAL** eller via aktiverat Hej JARVIS-läge: "Hej JARVIS, starta samtal".
När ett svar är färdiguppläst aktiveras mikrofonen automatiskt för nästa fråga.
Stoppa med **AVSLUTA SAMTAL**, mikrofonknappen eller säg "avsluta samtalet" / "sluta lyssna".
Läget är frivilligt, påslaget endast på den aktuella sidan, och avaktiveras efter en minuts tystnad, när appen lämnas, eller om mikrofonen/rösten inte går att använda.

Detta använder samma befintliga chatt, sparat samtal, webbsökning, påminnelse- och röstsystem som tidigare.
Rösterna turas om (mikrofonen är av under svar); det är inte en full-duplex WebRTC-anslutning.
Ingen ny API-nyckel krävs. Chatt- och röstförfrågningar kostar som tidigare. Webbläsarens taligenkänning och mikrofonbehörighet måste fungera; vissa enheter kan kräva ny tryckning och bakgrundslyssning stöds inte. En blockerad AI-röst provar reservrösten eller avslutar samtalet säkert.
