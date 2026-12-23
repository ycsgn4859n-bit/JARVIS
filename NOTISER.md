# JARVIS OS 7.0 — Notiser

## Användning
Öppna JARVIS från iPhones hemskärm. Under kärnan: välj **NOTISER**, ange din privata aktiveringskod och välj **Tillåt notiser**. Skriv inte koden i chatten. För en annan enhet används samma privata aktiveringskod. Notiser skickas till de anslutna enheterna, och registreringen kan stängas av per enhet.

Exempel på uttryckliga röst- och textkommandon:
- `Påminn mig om gymmet klockan 18`
- `Påminn mig om tvätten om fem minuter`
- `Påminn mig varje dag klockan 07:30 om frukost`
- `Visa mina påminnelser`
- `Avbryt påminnelse 123` (använd numret i listan)

Tider tolkas i Europe/Stockholm. En angiven tid utan datum som redan passerat blir nästa dag. Dagliga påminnelser använder svenskt lokalt klockslag. Observera att tidpunkter vid sommartidsomställningar kan vara speciella. Minutvis schemaläggning innebär att leveransen kan dröja; iOS, Fokus, nätverksanslutning och push-tjänster påverkar också hur notisen visas. Påminnelser kan visas på låsskärmen. Detta är inte SMS eller en medicinsk/säkerhetskritisk alarmtjänst.

## Drift
- `reminders.py`: privat API och svensk kommandotolkning. Endast uttryckliga kommandon skapar påminnelser, token används inte i AI-anrop.
- `Static/reminders.js`, `Static/sw.js`, manifest och befintligt gränssnitt: Web Push med en separat aktiveringskod.
- `supabase/reminders.sql`: tabeller och service-role-skyddade funktioner. RLS utan policy är avsiktligt: ingen direkt klientåtkomst. Serverns befintliga `SUPABASE_URL` och `SUPABASE_SECRET_KEY` används.
- `supabase/functions/jarvis-notify`: Edge Function som autentiserar en separat, slumpmässig 64-teckens worker-secret, skapar VAPID-nycklar och skickar notiser. Verifiering via plattformens JWT är avstängd eftersom funktionen gör sin egen autentisering. Cron använder den privata worker-hemligheten och anropar bara funktionen om det finns arbete. Nycklar och aktiveringskod ska aldrig committas.
- Vid ominstallation skapas ett singleton-värde (id 1) i `jarvis_push_config` med SHA-256-hash av en stark slumpmässig aktiveringskod och ett separat 64-teckens worker-token. Registrera minutvis cron som anropar funktionen med headern `x-jarvis-worker` från databasen, inte från offentlig kod. Worker skapar VAPID-nycklar vid första giltiga anropet. Supabase-migrationerna i det driftsatta projektet innehåller det faktiska schemat.
- Accepterat av en pushleverantör betyder inte kvitto på att en person läst notisen. Misslyckade utskick återförsöks upp till fem gånger, och leveransfel kan visas i påminnelselistan. Avbrytning av en påminnelse som redan skickas stöds inte.
