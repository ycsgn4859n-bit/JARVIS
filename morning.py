"""Explicit, private morning report commands; times are interpreted in Sweden."""
import re
from datetime import datetime
from fastapi import HTTPException
from reminders import db, verify_token, fmt, STOCKHOLM


def response(reply, sources=None):
    return {'reply': reply, 'web_used': False, 'sources': sources or [], 'citations': []}


def morning_command(message, token):
    msg = message.strip().rstrip(' .!?')
    msg = re.sub(r'^hej[ ,]+jarvis[ ,.!:]+', '', msg, flags=re.I)
    view = re.fullmatch(r'(?:visa|läs|läs upp|ge mig) (?:dagens |min )?morgonrapport(?:en)?', msg, re.I)
    info = re.fullmatch(r'(?:visa |hur är )?morgonrapport(?:en)?(?:s)? (?:inställningar|status|schema)', msg, re.I)
    switch = re.fullmatch(r'(aktivera|starta|stäng av|avaktivera|stoppa) morgonrapport(?:en)?', msg, re.I)
    schedule = re.fullmatch(r'(?:ändra |ställ in )?morgonrapport(?:en)? (?:vardagar|måndag till fredag) (\d{1,2})[:.]([0-5]\d) (?:och )?(?:helger|lördag och söndag) (\d{1,2})[:.]([0-5]\d)', msg, re.I)
    city = re.fullmatch(r'(?:ändra|byt) morgonrapport(?:en)?(?:s)? (?:ort|plats) till ([\wåäöÅÄÖ -]{2,80})', msg, re.I)
    if not any((view,info,switch,schedule,city)):
        return None
    try:
        verify_token(token)
        if view:
            rows=db('jarvis_morning_reports',params={'select':'report_date,body,sources','order':'report_date.desc','limit':'1'}) or []
            if not rows:return response('Ingen morgonrapport har skapats ännu, sir. Den kommer vid nästa schemalagda tid.')
            row=rows[0];today=datetime.now(STOCKHOLM).date().isoformat()
            prefix='' if row['report_date']==today else f"Senaste rapporten, från {row['report_date']}:\n\n"
            return response(prefix+row['body'],row['sources'])
        if info:
            rows=db('jarvis_morning_settings',params={'id':'eq.1','select':'enabled,weekday_time,weekend_time,city,next_at'}) or []
        else:
            args={}
            if switch:args['p_enabled']=switch.group(1).lower() in ('aktivera','starta')
            if schedule:
                h1,m1,h2,m2=map(int,schedule.groups())
                if h1>23 or h2>23:return response('Ange giltiga klockslag, sir.')
                args.update(p_weekday=f'{h1:02}:{m1:02}',p_weekend=f'{h2:02}:{m2:02}')
            if city:args['p_city']=city.group(1).strip()
            rows=db('rpc/jarvis_configure_morning','POST',payload=args) or []
        if not rows:return response('Morgonrapporten är inte konfigurerad ännu.')
        s=rows[0];text=f"Morgonrapport {'aktiverad' if s['enabled'] else 'avstängd'}, sir. Måndag–fredag {s['weekday_time'][:5]}, lördag–söndag {s['weekend_time'][:5]}. Väderort: {s['city']}."
        if s['enabled']:text+=f" Nästa rapport {fmt(s['next_at'])}."
        return response(text)
    except HTTPException as e:return response(str(e.detail))
    except Exception:return response('Jag kunde inte nå morgonrapportssystemet, sir.')
