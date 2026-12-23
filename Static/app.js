
const $ = s => document.querySelector(s);
const messages = $('#messages');

let history = [];
let busy = false;
let listening = false;
let speechVersion = 0;
let speechController = null;
let currentAudio = null;
let currentAudioURL = null;

let audioContext = null;
let analyser = null;
let audioSource = null;
let audioData = null;
let audioLevel = 0;

/* SYSTEMLÄGEN */

const colors = {
    idle: '#54ddff',
    listening: '#46ffad',
    thinking: '#ffb347',
    searching: '#b478ff',
    speaking: '#54ddff',
    error: '#ff4545'
};

function setState(state, text) {

    document.body.dataset.state = state;

    const color = colors[state] || colors.idle;

    document.body.style.setProperty('--cyan', color);

    $('#statusline').textContent = text;
    $('#statusline').style.color = color;
}

function idle() {
    setState('idle', 'INVÄNTAR INSTRUKTION');
}

idle();

/* JARVIS NEURAL PARTICLE ENGINE */

const wrap = $('.orb-wrap');

wrap.replaceChildren();

wrap.style.width = 'min(88vw, 390px)';
wrap.style.height = 'min(88vw, 390px)';
wrap.style.overflow = 'visible';
wrap.style.background = 'transparent';
wrap.style.transform = 'none';
wrap.style.filter = 'none';

const canvas = document.createElement('canvas');

canvas.style.width = '100%';
canvas.style.height = '100%';
canvas.style.display = 'block';
canvas.style.pointerEvents = 'none';

wrap.appendChild(canvas);

const ctx = canvas.getContext('2d');

let width = 0;
let height = 0;

function resizeSphere() {

    const rect = wrap.getBoundingClientRect();

    const dpr = Math.min(
        window.devicePixelRatio || 1,
        2
    );

    width = rect.width;
    height = rect.height;

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

resizeSphere();

window.addEventListener('resize', resizeSphere);

if ('ResizeObserver' in window) {
    new ResizeObserver(resizeSphere).observe(wrap);
}

/* SKAPA 2400 PARTIKLAR */

const particles = [];
const particleCount = 2400;

for (let i = 0; i < particleCount; i++) {

    const y = 1 - (i / (particleCount - 1)) * 2;

    const radius = Math.sqrt(1 - y * y);

    const angle = Math.PI * (3 - Math.sqrt(5)) * i;

    const depth = 0.72 + Math.random() * 0.28;

    particles.push({

        x: Math.cos(angle) * radius * depth,
        y: y * depth,
        z: Math.sin(angle) * radius * depth,

        size: 0.4 + Math.random() * 1.3,
        phase: Math.random() * Math.PI * 2,
        speed: 0.5 + Math.random() * 2,
        brightness: Math.random()
    });
}

/* ENERGITRÅDAR */

const filaments = [];

for (let i = 0; i < 24; i++) {

    filaments.push({

        tilt: Math.random() * Math.PI,
        phase: Math.random() * Math.PI * 2,
        speed: 0.15 + Math.random() * 0.4,
        radius: 0.8 + Math.random() * 0.22
    });
}

/* LJUDANALYS */

function prepareAudioContext() {

    try {

        const AudioContextClass =
            window.AudioContext ||
            window.webkitAudioContext;

        if (!AudioContextClass) return;

        if (!audioContext) {

            audioContext = new AudioContextClass();
        }

        if (audioContext.state === 'suspended') {

            audioContext.resume().catch(() => {});
        }

    } catch (e) {

        console.warn('Ljudanalys stöds inte.');
    }
}

document.addEventListener(
    'pointerdown',
    prepareAudioContext
);

document.addEventListener(
    'keydown',
    prepareAudioContext
);

function connectAudioAnalyser(audio) {

    if (!audioContext) return;

    try {

        analyser = audioContext.createAnalyser();

        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.8;

        audioData = new Uint8Array(
            analyser.frequencyBinCount
        );

        audioSource =
            audioContext.createMediaElementSource(audio);

        audioSource.connect(analyser);

        analyser.connect(audioContext.destination);

    } catch (e) {

        console.warn('Ljudanalys:', e.message);

        if (audioSource && audioContext) {

            try {
                audioSource.disconnect();
                audioSource.connect(audioContext.destination);
            } catch (_) {}
        }

        analyser = null;
    }
}

function getAudioLevel() {

    if (
        !analyser ||
        !audioData ||
        !currentAudio ||
        currentAudio.paused ||
        audioContext?.state !== 'running'
    ) {

        audioLevel *= 0.9;

        return audioLevel;
    }

    analyser.getByteFrequencyData(audioData);

    let sum = 0;

    const count = Math.min(48, audioData.length);

    for (let i = 0; i < count; i++) {

        sum += audioData[i];
    }

    const level = sum / count / 255;

    audioLevel += (level - audioLevel) * 0.2;

    return audioLevel;
}

/* 3D-PROJEKTION */

let rotation = 0;
let previousTime = 0;

function project(x, y, z, angle, radius) {

    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    const rx = x * cos - z * sin;
    const rz = x * sin + z * cos;

    const tilt = 0.22;

    const ry =
        y * Math.cos(tilt) -
        rz * Math.sin(tilt);

    const depth =
        y * Math.sin(tilt) +
        rz * Math.cos(tilt);

    const perspective = 3.8 / (3.8 - depth);

    return {

        x: width / 2 + rx * radius * perspective,

        y: height / 2 + ry * radius * perspective,

        z: depth,

        scale: perspective
    };
}

function hexToRGB(hex) {

    return {

        r: parseInt(hex.slice(1, 3), 16),

        g: parseInt(hex.slice(3, 5), 16),

        b: parseInt(hex.slice(5, 7), 16)
    };
}

/* RENDERING AV ENERGISFÄREN */

function animateSphere(timestamp) {

    requestAnimationFrame(animateSphere);

    if (document.hidden || !width || !height) {

        previousTime = timestamp;

        return;
    }

    const dt = Math.min(
        (timestamp - (previousTime || timestamp)) / 1000,
        0.05
    );

    previousTime = timestamp;

    const time = timestamp / 1000;

    const state = document.body.dataset.state;

    const color = colors[state] || colors.idle;

    const rgb = hexToRGB(color);

    const level = getAudioLevel();

    let speed = 0.18;
    let energy = 0.05;

    if (state === 'listening') {

        speed = 0.4;
        energy = 0.16 + Math.sin(time * 5) * 0.05;
    }

    if (state === 'thinking') {

        speed = 0.85;
        energy = 0.2;
    }

    if (state === 'searching') {

        speed = 1.3;
        energy = 0.25;
    }

    if (state === 'speaking') {

        speed = 0.35 + level;

        energy = analyser
            ? 0.08 + level * 0.65
            : 0.12 + Math.sin(time * 12) * 0.06;
    }

    if (state === 'error') {

        speed = 0.7;
        energy = 0.2;
    }

    rotation += speed * dt;

    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;

    const radius =
        Math.min(width, height) * 0.32 *
        (1 + energy * 0.18);

    /* MJUK ENERGIGLÖD */

    const glow = ctx.createRadialGradient(
        cx, cy, 0,
        cx, cy, radius * 1.6
    );

    glow.addColorStop(
        0,
        `rgba(${rgb.r},${rgb.g},${rgb.b},0.16)`
    );

    glow.addColorStop(
        0.4,
        `rgba(${rgb.r},${rgb.g},${rgb.b},0.07)`
    );

    glow.addColorStop(
        1,
        `rgba(${rgb.r},${rgb.g},${rgb.b},0)`
    );

    ctx.fillStyle = glow;

    ctx.fillRect(0, 0, width, height);

    ctx.globalCompositeOperation = 'lighter';

    /* RÖRLIGA PLASMATRÅDAR */

    for (const filament of filaments) {

        ctx.beginPath();

        for (let j = 0; j <= 65; j++) {

            const a = j / 65 * Math.PI * 1.8;

            const wave =
                Math.sin(a * 5 + time * 2 + filament.phase)
                * (0.04 + energy * 0.13);

            const r = filament.radius + wave;

            const angle =
                a + filament.phase +
                time * filament.speed;

            const x = Math.cos(angle) * r;

            const y =
                Math.sin(angle) *
                Math.cos(filament.tilt) * r;

            const z =
                Math.sin(angle) *
                Math.sin(filament.tilt) * r;

            const p = project(
                x, y, z, rotation, radius
            );

            if (j === 0) {

                ctx.moveTo(p.x, p.y);

            } else {

                ctx.lineTo(p.x, p.y);
            }
        }

        ctx.strokeStyle =
            `rgba(${rgb.r},${rgb.g},${rgb.b},${0.045 + energy * 0.16})`;

        ctx.lineWidth = 0.65;

        ctx.stroke();
    }

    /* LYSANDE PARTIKLAR */

    for (const particle of particles) {

        const ripple =
            Math.sin(
                particle.phase +
                time * particle.speed +
                particle.y * 8
            ) * (0.025 + energy * 0.13);

        const expansion = 1 + ripple;

        const p = project(

            particle.x * expansion,

            particle.y * expansion,

            particle.z * expansion,

            rotation,

            radius
        );

        const depth = Math.max(
            0,
            Math.min(1, (p.z + 1.2) / 2.4)
        );

        const flicker =
            0.75 +
            Math.sin(time * 3 + particle.phase) * 0.25;

        const alpha = Math.min(
            1,
            (0.1 + depth * 0.7) * flicker
        );

        const size =
            particle.size *
            p.scale *
            (1 + energy * 0.6);

        ctx.fillStyle =
            `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`;

        ctx.beginPath();

        ctx.arc(
            p.x,
            p.y,
            size,
            0,
            Math.PI * 2
        );

        ctx.fill();

        if (
            particle.brightness > 0.97 &&
            depth > 0.6
        ) {

            ctx.fillStyle =
                `rgba(230,250,255,${alpha * 0.8})`;

            ctx.beginPath();

            ctx.arc(
                p.x,
                p.y,
                size * 0.5,
                0,
                Math.PI * 2
            );

            ctx.fill();
        }
    }

    ctx.globalCompositeOperation = 'source-over';

    /* LJUDVÅGOR */

    const bars = document.querySelectorAll(
        '#waveform span'
    );

    bars.forEach((bar, i) => {

        if (
            state === 'speaking' &&
            analyser &&
            audioData
        ) {

            const index = Math.floor(
                i / Math.max(1, bars.length - 1) * 48
            );

            const value = audioData[index] || 0;

            bar.style.animation = 'none';

            bar.style.height =
                (3 + value / 255 * 30) + 'px';

        } else {

            bar.style.removeProperty('animation');

            bar.style.removeProperty('height');
        }
    });
}

requestAnimationFrame(animateSphere);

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

/* KÄLLHÄNVISNINGAR */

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

/* ÅTERSTÄLL MINNE */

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

    if (audioSource) {

        try {
            audioSource.disconnect();
        } catch (e) {}

        audioSource = null;
    }

    if (analyser) {

        try {
            analyser.disconnect();
        } catch (e) {}

        analyser = null;
    }

    audioData = null;
    audioLevel = 0;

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

        if (audioContext?.state === 'running') {

            connectAudioAnalyser(audio);
        }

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

wrap.addEventListener('click', async () => {

    prepareAudioContext();

    if (!currentAudio || busy || listening) return;

    if (currentAudio.paused) {

        try {

            if (
                !audioSource &&
                audioContext?.state === 'running'
            ) {

                connectAudioAnalyser(currentAudio);
            }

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

    prepareAudioContext();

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

        prepareAudioContext();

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
