JARVIS – Vercel-paket

1. Packa upp ZIP-filen.
2. Skapa ett NYTT GitHub-repository och ladda upp ALLA filer och mappar från den uppackade mappen (inte ZIP-filen).
3. I Vercel: Add New -> Project -> Importera GitHub-repositoryt.
4. Under Environment Variables lägger du till:
   OPENAI_API_KEY = din privata API-nyckel
   OPENAI_MODEL = gpt-4.1-mini
5. Deploy.
6. Öppna den skapade adressen och testa /health.

VIKTIGT:
- Lägg aldrig API-nyckeln i en fil som laddas upp till GitHub eller i webbläsaren.
- Lägg inte upp .env. Använd Vercels Environment Variables.
- Detta är en tidig prototyp. Innan du använder den privat på internet behöver vi lägga till inloggning, begränsning av anrop och bättre felhantering.
- Vercel-funktioner kan ha begränsningar jämfört med en alltid påslagen server.
