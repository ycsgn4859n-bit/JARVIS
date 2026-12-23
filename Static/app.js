const $ = s => document.querySelector(s);
const messages = $('#messages');

let history = [];
let busy = false;
let listening = false;
let speechVersion = 0;

/* SYSTEMLÄGEN OCH FÄRGER */

function setState(state, text) {
    document.body.dataset.state = state;

    const colors = {
        idle: '#54ddff',
        listening: '#46ffad',
        thinking: '#ffb347',
        speaking: '#54ddff',
        error: '#ff4545'
    };

    const speeds = {
        idle: '3s',
        listening: '0.8s',
        thinking: '1s',
        speaking: '0.45s',
        error: '0.6s'
    };

    const color = colors[state] || colors.idle;

    document.body.style.setProperty('--cyan', color);

    const wrap = $('.orb-wrap');
    const orb = $('.orb');
    const core = $('.orb-core');

    if (wrap) {
        wrap.style.setProperty(
            'filter',
            'none',
            'important'
        );

        wrap.style.setProperty(
            '--cyan',
            color,
            'important'
        );
    }

    if (orb) {
        orb.style.borderColor = color;

        orb.style.background =
            `radial-gradient(circle,
            #ffffff 0%,
            ${color} 25%,
            #06354c 60%,
            #020b13 100%)`;

        orb.style.boxShadow =
            `0 0 45px ${color}`;

        orb.style.animationDuration =
            speeds[state];
    }

    if (core) {
        core.style.background = color;

        core.style.boxShadow =
            `0 0 25px ${color},
             0 0 45px ${color}`;
    }

    document.querySelectorAll('.ring').forEach(ring => {
        if (ring.classList.contains('ring-b')) {
            ring.style.borderTopColor = color;
            ring.style.borderBottomColor = color;

            ring.style.filter =
                `drop-shadow(0 0 6px ${color})`;

            ring.style.animationDuration =
                state === 'thinking' ? '1.5s' :
                state === 'listening' ? '3s' :
                state === 'speaking' ? '2s' : '9s';

        } else if (ring.classList.contains('ring-d')) {
            ring.style.borderLeftColor = color;
            ring.style.borderRightColor = color;

        } else {
            ring.style.borderColor = color;
        }
    });

    $('#statusline').textContent = text;
    $('#statusline').style.color = color;
}

function idle() {
    setState('idle', 'INVÄNTAR INSTRUKTION');
}

idle();

/* PERMANENT LOKALT MINNE */

try {
    const saved = JSON.parse(
        localStorage.getItem('jarvis_history') || '[]'
    );

    if (Array.isArray(saved)) {
        history = saved.filter(m =>
            m &&
            ['user', 'assistant'].includes(m.role) &&
            typeof m.content === 'string'
        );
    }
} catch (e) {
    history = [];
}

function saveMemory() {
    try {
        localStorage.setItem(
            'jarvis_history',
            JSON.stringify(history)
        );
    } catch (e) {
        console.warn('Minnet kunde inte sparas.');
    }
}

/* MEDDELANDEN */

function addMessage(who, text) {
    const div = document.createElement('div');
    div.className = 'msg ' + who;

    const label = document.createElement('label');
    label.textContent = who === 'user' ? 'DU' : 'JARVIS';

    const p = document.createElement('p');
    p.textContent = text;

    div.append(label, p);
    messages.append(div);

    messages.scrollTop = messages.scrollHeight;

    return p;
}

history.forEach(m => {
    addMessage(
        m.role === 'user' ? 'user' : 'jarvis',
        m.content
    );
});

/* RÖSTSYSTEM */

function stopSpeech() {
    speechVersion++;

    if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
    }
}

function speak(text) {
    if (!('speechSynthesis' in window)) {
        idle();
        return;
    }

    stopSpeech();

    const version = speechVersion;
    const u = new SpeechSynthesisUtterance(text);

    u.lang = 'sv-SE';
    u.rate = 0.96;

    const voices = window.speechSynthesis.getVoices();

    u.voice = voices.find(v =>
        v.lang.toLowerCase().startsWith('sv')
    ) || null;

    u.onstart = () => {
        if (version === speechVersion) {
            setState('speaking', 'JARVIS TALAR');
        }
    };

    u.onend = () => {
        if (version === speechVersion) {
            idle();
        }
    };

    u.onerror = () => {
        if (version === speechVersion) {
            idle();
        }
    };

    idle();

    try {
        window.speechSynthesis.speak(u);
    } catch (e) {
        idle();
    }
}

/* AI-KOMMUNIKATION */

async function send(text) {
    if (!text.trim() || busy) return;

    stopSpeech();

    if (text.trim().toLowerCase() === 'rensa minnet') {
        history = [];

        saveMemory();

        messages.replaceChildren();

        addMessage(
            'jarvis',
            'Mitt lokala minne är nu rensat.'
        );

        $('#prompt').value = '';

        idle();
        return;
    }

    busy = true;

    addMessage('user', text);

    $('#prompt').value = '';

    setState(
        'thinking',
        'BEARBETAR INSTRUKTION'
    );

    const pending = addMessage(
        'jarvis',
        'Analyserar…'
    );

    try {
        const r = await fetch('/api/chat', {
            method: 'POST',

            headers: {
                'Content-Type': 'application/json'
            },

            body: JSON.stringify({
                message: text,
                history: history.slice(-20)
            })
        });

        const data = await r.json();

        if (!r.ok) {
            throw new Error(
                data.detail || 'Okänt fel'
            );
        }

        pending.textContent = data.reply;

        history.push({
            role: 'user',
            content: text
        });

        history.push({
            role: 'assistant',
            content: data.reply
        });

        history = history.slice(-500);

        saveMemory();

        messages.scrollTop = messages.scrollHeight;

        speak(data.reply);

    } catch (e) {
        pending.textContent = e.message;

        setState(
            'error',
            'KONTROLLERA SYSTEMINSTÄLLNINGAR'
        );

    } finally {
        busy = false;
    }
}

/* SKICKA MEDDELANDEN */

$('#chat-form').addEventListener('submit', e => {
    e.preventDefault();

    if (!listening) {
        send($('#prompt').value);
    }
});

/* SYSTEMKLOCKA */

function updateClock() {
    $('#clock').textContent =
        new Date().toLocaleTimeString('sv-SE');
}

updateClock();

setInterval(updateClock, 1000);

/* MIKROFON */

const SpeechRecognition =
    window.SpeechRecognition ||
    window.webkitSpeechRecognition;

if (SpeechRecognition) {

    const rec = new SpeechRecognition();

    rec.lang = 'sv-SE';
    rec.interimResults = false;

    rec.onstart = () => {
        listening = true;

        setState(
            'listening',
            'LYSSNAR…'
        );
    };

    rec.onresult = e => {
        const text = e.results[0][0].transcript;

        $('#prompt').value = text;

        send(text);
    };

    rec.onerror = () => {
        listening = false;

        if (!busy) {
            setState(
                'error',
                'MIKROFONEN KUNDE INTE ANVÄNDAS'
            );
        }
    };

    rec.onend = () => {
        listening = false;

        if (
            document.body.dataset.state === 'listening'
        ) {
            idle();
        }
    };

    $('#mic').addEventListener('click', () => {

        if (busy || listening) return;

        stopSpeech();

        try {
            listening = true;

            rec.start();

        } catch (e) {
            listening = false;

            setState(
                'error',
                'MIKROFONFEL'
            );
        }
    });

} else {
    $('#mic').disabled = true;

    $('#mic').title =
        'Röstinmatning stöds inte';
}
