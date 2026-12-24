"""Private, explicitly controlled proactive notifications."""
import re
from fastapi import HTTPException
from reminders import db, verify_token


def proactive_command(message, token):
    msg = re.sub(r'^hej[ ,]+jarvis[ ,.!:]+', '', message.strip().rstrip(' .!?'), flags=re.I)
    status = re.fullmatch(r'(?:visa |hur är )?(?:proaktivt läge|proaktiva notiser)(?:s)?(?: status| inställningar)?', msg, re.I)
    toggle = re.fullmatch(r'(aktivera|starta|sätt på|stäng av|avaktivera|stoppa) (proaktivt läge|proaktiva notiser|förvarningar|vädernotiser|vädervarningar)', msg, re.I)
    if not status and not toggle:
        return None
    try:
        verify_token(token)
        if toggle:
            on = toggle.group(1).lower() in ('aktivera','starta','sätt på')
            target = toggle.group(2).lower()
            key = 'p_enabled' if target.startswith('proaktiv') else 'p_reminder' if target=='förvarningar' else 'p_weather'
            rows = db('rpc/jarvis_configure_proactive','POST',payload={key:on}) or []
        else:
            rows = db('jarvis_proactive_settings',params={'id':'eq.1','select':'enabled,reminder_alerts,weather_alerts'}) or []
        if not rows:
            return 'Proaktivt läge är inte konfigurerat ännu, sir.'
        s=rows[0]
        return ('Proaktivt läge: '+('aktivt' if s['enabled'] else 'avstängt')+
                '. Förvarningar: '+('på' if s['reminder_alerts'] else 'av')+
                '. Prognosbaserade vädernotiser: '+('på' if s['weather_alerts'] else 'av')+
                '. Förvarningar skickas cirka 30 minuter före en sparad påminnelse. Extrameddelanden är tysta från 21:00 fram till din morgonrapport. Vanliga påminnelser påverkas inte, sir.')
    except HTTPException as e:
        return str(e.detail)
    except Exception:
        return 'Jag kunde inte nå det proaktiva systemet, sir.'
