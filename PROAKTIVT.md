# JARVIS OS 7.2 — proaktivt läge

Proaktiva notiser bygger på fasta, kontrollerbara regler utan extra AI-modellanrop.
* Förvarning cirka 30 minuter före en påminnelse som skapades minst 45 minuter före förfallotiden. Den ordinarie påminnelsen finns kvar. Inga förvarningar skickas för korta testpåminnelser.
* Prognosbaserade vädernotiser från Open-Meteo: nederbörd nära fryspunkten/underkyld nederbörd, minst 3 cm snö på sex timmar eller vindbyar minst 20 m/s. Kontroll varje timme. En per risktyp och lokal kalenderdag, endast för kommande sex timmar. Detta är inte officiella varningar.
* Tyst från kl. 21 till den inställda morgonrapporttiden; tiderna följer Europe/Stockholm. Befintliga påminnelser och morgonrapporter påverkas inte. OS kan fördröja leverans.
* Förvarningarnas unika nycklar förhindrar dubbla köposter. Gamla förvarningar förfaller; avbrutna ordinarie påminnelser ger inte nya förvarningar. Notiser som redan skickats kan inte återkallas.
* Användarens privata plats och inställningar läses från databasen, aldrig från kod.

Kommandon (efter privat aktivering av notiser):
- Proaktivt läge status
- Aktivera proaktivt läge
- Stäng av proaktivt läge
- Aktivera/stäng av förvarningar
- Aktivera/stäng av vädernotiser

Installera SQL i `supabase/proactive.sql`, driftsätt `jarvis-proactive` med befintlig worker-autentisering och uppdatera `jarvis-notify`. Schemalägg `jarvis_queue_proactive_reminders()` varje minut och väderfunktionen timvis vid minut 05 under tillåtet tidsfönster. Använd skyddad worker-hemlighet från konfigurationen (inte en hemlighet i cron-koden). Huvudinställningen är avstängd vid installation tills administratören aktiverar den.
