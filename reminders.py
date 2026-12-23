"""Private, single-owner reminders. No model can create or delete reminders implicitly."""
import hashlib
import hmac
import json
import os
import re
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request as IncomingRequest
from pydantic import BaseModel, Field

router = APIRouter(prefix='/api/reminders')
STOCKHOLM = ZoneInfo('Europe/Stockholm')


def db(table, method='GET', params=None, payload=None, prefer='return=representation'):
    url = os.getenv('SUPABASE_URL', '').rstrip('/')
    key = os.getenv('SUPABASE_SECRET_KEY', '')
    if not url.startswith('https://') or not key:
        raise RuntimeError('Reminders database is not configured')
    headers = {'apikey': key, 'Content-Type': 'application/json', 'Prefer': prefer}
    if not key.startswith('sb_secret_'):
        headers['Authorization'] = 'Bearer ' + key
    uri = url + '/rest/v1/' + table
    if params:
        uri += '?' + urlencode(params)
    data = json.dumps(payload).encode() if payload is not None else None
    with urlopen(Request(uri, data=data, headers=headers, method=method), timeout=10) as response:
        raw = response.read()
        return json.loads(raw) if raw else None


def verify_token(token):
    if not isinstance(token, str) or not 24 <= len(token) <= 128:
        raise HTTPException(401, 'Aktivera notiser med din privata aktiveringskod.')
    try:
        rows = db('jarvis_push_config', params={'id': 'eq.1', 'select': 'enrollment_hash'})
    except Exception:
        raise HTTPException(503, 'Notissystemet är inte installerat ännu.')
    expected = rows[0].get('enrollment_hash') if rows else None
    digest = hashlib.sha256(token.encode()).hexdigest()
    if not isinstance(expected, str) or not hmac.compare_digest(expected, digest):
        raise HTTPException(401, 'Aktiveringskoden är fel.')


def token_from(request):
    auth = request.headers.get('authorization', '')
    return auth[7:] if auth.startswith('Bearer ') else ''


def trusted_endpoint(endpoint):
    try:
        url = urlsplit(endpoint)
        host = url.hostname or ''
        if url.scheme != 'https' or url.username or url.password or url.port not in (None, 443) or url.fragment:
            return False
        return (host.endswith('.push.apple.com') or host == 'push.apple.com' or
                host == 'fcm.googleapis.com' or host == 'updates.push.services.mozilla.com' or
                host.endswith('.notify.windows.com'))
    except ValueError:
        return False


class Subscription(BaseModel):
    endpoint: str = Field(min_length=10, max_length=2048)
    keys: dict[str, str]


class Endpoint(BaseModel):
    endpoint: str = Field(min_length=10, max_length=2048)


@router.get('/key')
def public_key(request: IncomingRequest):
    verify_token(token_from(request))
    try:
        rows = db('jarvis_push_config', params={'id': 'eq.1', 'select': 'vapid_public'})
        key = rows[0].get('vapid_public') if rows else None
        if not key:
            raise RuntimeError('worker initializing')
        return {'public_key': key}
    except Exception:
        raise HTTPException(503, 'Notissystemet startar. Försök igen om en minut.')


@router.post('/subscribe')
def subscribe(req: Subscription, request: IncomingRequest):
    verify_token(token_from(request))
    if not trusted_endpoint(req.endpoint):
        raise HTTPException(400, 'Pushadressen stöds inte.')
    if set(req.keys) != {'auth', 'p256dh'} or any(not re.fullmatch(r'[A-Za-z0-9_-]{16,180}', v) for v in req.keys.values()):
        raise HTTPException(400, 'Ogiltig prenumeration.')
    try:
        db('jarvis_push_subscriptions', 'POST', {'on_conflict': 'endpoint'},
           {'endpoint': req.endpoint, 'subscription': req.model_dump()},
           'resolution=merge-duplicates,return=minimal')
        return {'ok': True}
    except Exception:
        raise HTTPException(503, 'Kunde inte spara prenumerationen.')


@router.post('/unsubscribe')
def unsubscribe(req: Endpoint, request: IncomingRequest):
    verify_token(token_from(request))
    try:
        db('jarvis_push_subscriptions', 'DELETE', {'endpoint': 'eq.' + req.endpoint}, prefer='return=minimal')
        return {'ok': True}
    except Exception:
        raise HTTPException(503, 'Kunde inte ta bort prenumerationen.')


NUMBERS = {'en': 1, 'ett': 1, 'två': 2, 'tre': 3, 'fyra': 4, 'fem': 5, 'sex': 6, 'sju': 7, 'åtta': 8, 'nio': 9, 'tio': 10, 'elva': 11, 'tolv': 12, 'tretton': 13, 'fjorton': 14, 'femton': 15, 'sexton': 16, 'sjutton': 17, 'arton': 18, 'nitton': 19, 'tjugo': 20, 'tjugoett': 21, 'tjugotvå': 22, 'tjugotre': 23, 'trettio': 30, 'fyrtio': 40, 'femtio': 50, 'sextio': 60}
NUMBER = r'(?:\d{1,5}|' + '|'.join(sorted(NUMBERS, key=len, reverse=True)) + r')'
WEEKDAYS = ['måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag', 'söndag']


def number(word):
    return int(word) if word.isdigit() else NUMBERS[word.lower()]


def valid_local(day, hour, minute):
    local = datetime(day.year, day.month, day.day, hour, minute, tzinfo=STOCKHOLM)
    if local.astimezone(timezone.utc).astimezone(STOCKHOLM).replace(tzinfo=None) != local.replace(tzinfo=None):
        raise ValueError('Den tiden finns inte på grund av sommartidsomställningen. Välj en annan tid.')
    # Ambiguous autumn DST times: ask instead of silently choosing one.
    if local.replace(fold=1).utcoffset() != local.utcoffset():
        raise ValueError('Den tiden inträffar två gånger på grund av vintertidsomställningen. Välj en annan tid.')
    return local


def parse_reminder(message, now=None):
    now = (now or datetime.now(STOCKHOLM)).astimezone(STOCKHOLM)
    command = re.sub(r'^\s*(?:hej[ ,]+jarvis[ ,.!:]+)?(?:kan du\s+|skulle du kunna\s+)?påminn mig\b', '', message, count=1, flags=re.I).strip(' ,.!?')
    daily = bool(re.search(r'\b(?:varje dag|dagligen)\b', command, re.I))
    command = re.sub(r'\b(?:varje dag|dagligen)\b', '', command, flags=re.I).strip()
    rel = re.search(r'\bom\s+(' + NUMBER + r')\s*(sekunder?|minuter?|minut|min|timmar?|timme|dagar?|dygn)\b', command, re.I)
    if rel:
        if daily:
            raise ValueError('Ange ett klockslag för en daglig påminnelse.')
        n = number(rel.group(1).lower())
        unit = rel.group(2).lower()
        seconds = n * (1 if unit.startswith('sek') else 60 if unit.startswith('min') else 3600 if unit.startswith('tim') else 86400)
        if not 60 <= seconds <= 366 * 86400:
            raise ValueError('Ange en tid mellan en minut och ett år framåt.')
        due = (now.astimezone(timezone.utc) + timedelta(seconds=seconds)).astimezone(STOCKHOLM)
        body = command[:rel.start()] + command[rel.end():]
    else:
        match = re.search(r'\b(?:klockan|kl\.?|klockan är)\s*(' + NUMBER + r')(?:[:.]([0-5]\d))?\b', command, re.I)
        if not match:
            raise ValueError('Ange en tid, exempelvis "påminn mig om gymmet imorgon klockan 18" eller "påminn mig om tvätten om 10 minuter".')
        h = number(match.group(1).lower())
        m = int(match.group(2) or 0)
        if h > 23:
            raise ValueError('Ange klockslaget mellan 00:00 och 23:59.')
        body = command[:match.start()] + ' ' + command[match.end():]
        date_match = re.search(r'\b(\d{4}-\d{2}-\d{2}|i övermorgon|övermorgon|i morgon|imorgon|idag|i dag|(?:nästa |på )?(?:' + '|'.join(WEEKDAYS) + r'))\b', body, re.I)
        day = now.date()
        if date_match:
            value = date_match.group(1).lower()
            if value.startswith('20'):
                day = datetime.strptime(value, '%Y-%m-%d').date()
            elif 'övermorgon' in value:
                day += timedelta(days=2)
            elif 'morgon' in value:
                day += timedelta(days=1)
            elif value not in ('idag', 'i dag'):
                weekday = WEEKDAYS.index(value.split()[-1])
                delta = (weekday - now.weekday()) % 7
                if value.startswith('nästa') or delta == 0 and (h, m) <= (now.hour, now.minute):
                    delta = delta or 7
                day += timedelta(days=delta)
            body = body[:date_match.start()] + ' ' + body[date_match.end():]
        due = valid_local(day, h, m)
        if due <= now and (not date_match or daily):
            due = valid_local(day + timedelta(days=1), h, m)
        if due <= now or due.astimezone(timezone.utc) - now.astimezone(timezone.utc) > timedelta(days=366):
            raise ValueError('Välj en tid i framtiden inom ett år.')
    body = re.sub(r'^\s*(?:om\s+|att\s+|på\s+)', '', body.strip(' ,.!?'), flags=re.I)
    body = ' '.join(body.split()).strip(' ,.!?')
    if not body or len(body) > 400:
        raise ValueError('Ange vad jag ska påminna dig om, högst 400 tecken.')
    return body, due, daily


def fmt(value):
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace('Z', '+00:00'))
    return value.astimezone(STOCKHOLM).strftime('%Y-%m-%d kl. %H:%M')


def reminder_command(message, token):
    """Returns a truthful chat response for explicit reminder commands, or None."""
    msg = message.strip().rstrip(' .!?')
    create = re.match(r'^\s*(?:hej[ ,]+jarvis[ ,.!:]+)?(?:kan du\s+|skulle du kunna\s+)?påminn mig\b', msg, re.I)
    listing = re.fullmatch(r'(?:visa|lista|vilka är) (?:mina )?påminnelser', msg, re.I)
    cancel = re.fullmatch(r'(?:ta bort|avbryt|radera) påminnelse\s*(\d{1,16})', msg, re.I)
    if not (create or listing or cancel):
        return None
    try:
        verify_token(token)
        if listing:
            rows = db('jarvis_reminders', params={'select': 'id,body,due_at,repeat_daily,status', 'status': 'in.(pending,sending,failed)', 'kind': 'eq.reminder', 'order': 'due_at.asc', 'limit': '30'}) or []
            if not rows:
                return 'Inga kommande påminnelser, sir.'
            return 'Dina påminnelser:\n' + '\n'.join(f"{r['id']}. {r['body']} – {fmt(r['due_at'])}" + (' (dagligen)' if r['repeat_daily'] else '') + (' [leveransfel]' if r['status']=='failed' else '') for r in rows)
        if cancel:
            rows = db('jarvis_reminders', 'PATCH', {'id': 'eq.' + cancel.group(1), 'status': 'in.(pending,failed)', 'kind': 'eq.reminder'}, {'status': 'cancelled'}) or []
            return 'Påminnelsen har avbrutits, sir.' if rows else 'Påminnelsen finns inte eller har redan börjat skickas.'
        body, due, daily = parse_reminder(msg)
        devices = db('jarvis_push_subscriptions', params={'select': 'endpoint', 'limit': '1'})
        if not devices:
            return 'Aktivera notiser på din iPhone först med knappen under JARVIS-kärnan.'
        pending = db('jarvis_reminders', params={'select': 'id', 'status': 'in.(pending,sending)', 'kind': 'eq.reminder', 'limit': '100'}) or []
        if len(pending) >= 100:
            return 'Du har redan 100 aktiva påminnelser. Avbryt en innan du skapar fler.'
        rows = db('jarvis_reminders', 'POST', payload={'body': body, 'due_at': due.astimezone(timezone.utc).isoformat(), 'repeat_daily': daily})
        if not rows or 'id' not in rows[0]:
            raise RuntimeError('reminder not saved')
        return f"Påminnelse {rows[0]['id']} sparad, sir. {body} – {fmt(due)}" + (' och därefter varje dag.' if daily else '.')
    except HTTPException as e:
        return str(e.detail)
    except ValueError as e:
        return str(e)
    except Exception:
        return 'Jag kunde inte genomföra påminnelsekommandot. Notissystemet eller databasen svarade inte.'
