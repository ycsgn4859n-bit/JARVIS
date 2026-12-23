# JARVIS OS 7.1 — Morgonrapport

Schemat kan ställas separat för vardagar och helger i svensk lokal tid. Helgdagar som infaller på en vardag följer vardagsschemat. Ort för väderprognosen kan väljas i appen. Rapporten innehåller färsk prognos från Open-Meteo, upp till tre aktuella SVT-rubriker med länkar och dagens privata påminnelser. Nyheter och väder hämtas ett par minuter före utskick. Vid källfel markeras den delen som otillgänglig. Pushleverans kan fördröjas av internet eller iOS.

Röst- och textkommandon efter aktivering av notiser:
- Visa morgonrapporten
- Läs upp morgonrapporten
- Morgonrapportens status
- Stäng av morgonrapporten
- Aktivera morgonrapporten
- Morgonrapport vardagar 07:00 helger 08:00
- Byt morgonrapportens ort till Skövde

Systemet använder privata Supabase-tabeller med RLS och en separat Edge Function, `jarvis-morning`, som autentiseras med befintlig skyddad worker-hemlighet. Cron kontrollerar kommande rapporter varje minut och genererar endast när det är dags. `jarvis_complete_morning` sparar rapporten och lägger till en push i befintlig kö atomärt. Rapporten skickas genom den befintliga notismotorn. En befintlig privat aktiveringskod krävs för att läsa eller ändra rapporten. Inga privata påminnelser skickas till väder- eller nyhetskällorna. Körtider och aktiva inställningar finns i databasen, inte som hemligheter i GitHub.
