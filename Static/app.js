const $ = s => document.querySelector(s);
const messages = $('#messages');

let history = [];
let busy = false;
let listening = false;
let speechVersion = 0;
let speechController = null;
let currentAudio = null;
let currentAudioURL = null;

/* SYSTEMLÄGEN OCH FÄRGER */

function setState(state, text) {

    document.body.dataset.state = state;

    const colors = {
        idle: '#54ddff',
        listening: '#46ffad',
        thinking: '#ffb347',
        searching: '#b478ff',
        speaking: '#54ddff',
        error: '#ff4545'
    };

    const speeds = {
        idle: '3s',
        listening: '0.8s',
        thinking: '1s',
        searching: '0.6s',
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
            'filter', 'none', 'important'
        );

        wrap.style.setProperty(
            '--cyan', color, 'important'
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
                state === 'searching' ? '1s' :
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

    setState(
        'idle',
        'INVÄNTAR INSTRUKTION'
    );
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

    label.textContent =
        who === 'user' ? 'DU' : 'JARVIS';

    const p = document.createElement('p');

    p.textContent = text;

    div.append(label, p);

    messages.append(div);

    messages.scrollTop = messages.scrollHeight;

    return p;
}

/* SÄKRA WEBBLÄNKAR */

function safeURL(value) {

    try {

        const url = new URL(value);

        if (
            url.protocol === 'https:' ||
            url.protocol === 'http:'
        ) {
            return url.href;
        }

    } catch (e) {}

    return null;
}

/* KÄLLHÄNVISNINGAR I TEXTEN */

function renderCitations(p, text, citations) {

    p.textContent = text;

    if (!Array.isArray(citations)) return;

    const chars = Array.from(text);

    const valid = citations.filter(c =>
        c &&
        safeURL(c.url) &&
        Number.isInteger(c.start) &&
        Number.isInteger(c.end) &&
        c.start >= 0 &&
        c.end >= c.start &&
        c.end <= chars.length
    ).sort((a, b) => a.end - b.end);

    if (!valid.length) return;

    p.replaceChildren();

    let cursor = 0;
    const numbers = new Map();

    valid.forEach(c => {

        if (c.end < cursor) return;

        const url = safeURL(c.url);

        p.append(
            document.createTextNode(
                chars.slice(cursor, c.end).join('')
            )
        );

        if (!numbers.has(url)) {
            numbers.set(url, numbers.size + 1);
        }

        const link = document.createElement('a');

        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';

        link.textContent =
            ' [' + numbers.get(url) + ']';

        link.title = c.title || url;

        link.style.color = '#b478ff';
        link.style.fontSize = '11px';
        link.style.textDecoration = 'none';

        p.append(link);

        cursor = c.end;
    });

    p.append(
        document.createTextNode(
            chars.slice(cursor).join('')
        )
    );
}

/* KLICKBARA KÄLLOR */

function addSources(p, sources, webUsed) {

    if (!webUsed && !sources?.length) return;

    const container = document.createElement('div');

    container.style.marginTop = '12px';
    container.style.paddingTop = '10px';

    container.style.borderTop =
        '1px solid #b478ff44';

    const title = document.createElement('div');

    title.textContent = webUsed
        ? '🌐 GLOBAL NETWORK // WEBBSÖKNING'
        : 'KÄLLOR';

    title.style.color = '#b478ff';
    title.style.fontSize = '9px';
    title.style.letterSpacing = '.1em';
    title.style.marginBottom = '8px';

    container.append(title);

    const seen = new Set();

    if (Array.isArray(sources)) {

        sources.forEach(source => {

            if (!source) return;

            const url = safeURL(source.url);

            if (!url || seen.has(url)) return;

            seen.add(url);

            const link = document.createElement('a');

            link.href = url;
            link.target = '_blank';

            link.rel = 'noopener noreferrer';

            link.textContent =
                '↗ ' + (source.title || url);

            link.style.display = 'block';
            link.style.color = '#b478ff';
            link.style.fontSize = '11px';
            link.style.padding = '5px 0';
            link.style.overflowWrap = 'anywhere';

            link.style.textDecoration = 'none';

            container.append(link);
        });
    }

    if (!seen.size) {

        const info = document.createElement('div');

        info.textContent =
            'Inga separata källänkar returnerades.';

        info.style.fontSize = '10px';
        info.style.color = '#648fa5';

        container.append(info);
    }

    p.parentElement.append(container);

    messages.scrollTop = messages.scrollHeight;
}

/* ÅTERSTÄLL SPARADE KONVERSATIONER */

history.forEach(m => {

    const p = addMessage(
        m.role === 'user' ? 'user' : 'jarvis',
        m.content
    );

    if (m.role === 'assistant') {

        renderCitations(
            p,
            m.content,
            m.citations
        );

        addSources(
            p,
            m.sources,
            m.web_used
        );
    }
});

/* STOPPA RÖST */

function stopSpeech() {

    speechVersion++;

    if (speechController) {

        speechController.abort();
        speechController = null;
    }

    if (currentAudio) {

        currentAudio.pause();

        currentAudio.onended = null;
        currentAudio.onerror = null;
        currentAudio.onplaying = null;

        currentAudio.removeAttribute('src');

        currentAudio.load();

        currentAudio = null;
    }

    if (currentAudioURL) {

        URL.revokeObjectURL(currentAudioURL);

        currentAudioURL = null;
    }

    if ('speechSynthesis' in window) {

        window.speechSynthesis.cancel();
    }
}

/* RESERVRÖST */

function fallbackSpeak(text, version) {

    if (version !== speechVersion) return;

    if (!('speechSynthesis' in window)) {

        setState(
            'error',
            'RÖSTEN KUNDE INTE SPELAS'
        );

        return;
    }

    const u = new SpeechSynthesisUtterance(text);

    u.lang = 'sv-SE';
    u.rate = 0.9;
    u.pitch = 0.8;

    const voices =
        window.speechSynthesis.getVoices();

    u.voice = voices.find(v =>
        v.lang.toLowerCase().startsWith('sv')
    ) || null;

    u.onstart = () => {

        if (version === speechVersion) {

            setState(
                'speaking',
                'JARVIS TALAR // RESERVRÖST'
            );
        }
    };

    u.onend = () => {

        if (version === speechVersion) idle();
    };

    u.onerror = () => {

        if (version === speechVersion) {

            setState(
                'error',
                'RÖSTEN KUNDE INTE SPELAS'
            );
        }
    };

    try {

        window.speechSynthesis.speak(u);

    } catch (e) {

        setState('error', 'RÖSTFEL');
    }
}

/* RÖSTANPASSNING */

function cleanSpeechText(text) {

    return text

        .replace(
            /\[([^\]]+)\]\(https?:\/\/[^)]+\)/g,
            '$1'
        )

        .replace(/https?:\/\/[^\s]+/g, '')

        .replace(/[*#`_]/g, '')

        .replace(/\[\d+\]/g, '')

        .trim();
}

/* OPENAI RÖSTMOTOR */

async function speak(text) {

    stopSpeech();

    text = cleanSpeechText(text);

    if (!text) {

        idle();

        return;
    }

    const version = speechVersion;

    speechController = new AbortController();

    setState(
        'thinking',
        'GENERERAR AI-RÖST'
    );

    try {

        const r = await fetch('/api/speech', {

            method: 'POST',

            headers: {
                'Content-Type': 'application/json'
            },

            signal: speechController.signal,

            body: JSON.stringify({
                text: text.slice(0, 4000)
            })
        });

        if (version !== speechVersion) return;

        if (!r.ok) {

            throw new Error(
                'AI-rösten kunde inte laddas'
            );
        }

        const blob = await r.blob();

        if (version !== speechVersion) return;

        if (!blob.type.startsWith('audio/')) {

            throw new Error('Ogiltigt ljudformat');
        }

        speechController = null;

        currentAudioURL = URL.createObjectURL(blob);

        const audio = new Audio(currentAudioURL);

        currentAudio = audio;

        audio.volume = 1;

        audio.onplaying = () => {

            if (version === speechVersion) {

                setState(
                    'speaking',
                    'JARVIS TALAR // AI VOICE'
                );
            }
        };

        audio.onended = () => {

            if (version !== speechVersion) return;

            stopSpeech();

            idle();
        };

        audio.onerror = () => {

            if (version !== speechVersion) return;

            stopSpeech();

            fallbackSpeak(
                text,
                speechVersion
            );
        };

        try {

            await audio.play();

        } catch (e) {

            if (version !== speechVersion) return;

            if (e.name === 'NotAllowedError') {

                setState(
                    'idle',
                    'TRYCK PÅ KÄRNAN FÖR ATT SPELA RÖSTEN'
                );

            } else {

                throw e;
            }
        }

    } catch (e) {

        if (version !== speechVersion) return;

        if (e.name === 'AbortError') return;

        console.warn('AI-röst:', e.message);

        stopSpeech();

        setState(
            'thinking',
            'AKTIVERAR RESERVRÖST'
        );

        fallbackSpeak(
            text,
            speechVersion
        );
    }
}

/* MANUELL LJUDUPPSPELNING */

$('.orb-wrap').addEventListener('click', async () => {

    if (!currentAudio || busy || listening) return;

    if (currentAudio.paused) {

        try {

            await currentAudio.play();

        } catch (e) {

            setState(
                'error',
                'LJUDUPPSPELNING BLOCKERAD'
            );
        }
    }
});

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

                history: history.slice(-20).map(m => ({
                    role: m.role,
                    content: m.content
                }))
            })
        });

        const data = await r.json();

        if (!r.ok) {

            throw new Error(
                data.detail || 'Okänt fel'
            );
        }

        if (typeof data.reply !== 'string') {

            throw new Error('Ogiltigt AI-svar');
        }

        const sources = Array.isArray(data.sources)
            ? data.sources
            : [];

        const citations = Array.isArray(data.citations)
            ? data.citations
            : [];

        const webUsed = data.web_used === true;

        renderCitations(
            pending,
            data.reply,
            citations
        );

        addSources(
            pending,
            sources,
            webUsed
        );

        history.push({

            role: 'user',
            content: text
        });

        history.push({

            role: 'assistant',
            content: data.reply,
            sources: sources,
            citations: citations,
            web_used: webUsed
        });

        history = history.slice(-500);

        saveMemory();

        messages.scrollTop = messages.scrollHeight;

        if (webUsed) {

            setState(
                'searching',
                'GLOBAL NETWORK // SEARCH COMPLETE'
            );

            await new Promise(
                resolve => setTimeout(resolve, 1200)
            );
        }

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
