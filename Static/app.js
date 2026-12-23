const $ = s => document.querySelector(s);
const messages = $('#messages');

let history = [];
let busy = false;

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

function speak(text) {
    if (!('speechSynthesis' in window)) return;

    window.speechSynthesis.cancel();

    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'sv-SE';
    u.rate = 0.96;

    const voices = window.speechSynthesis.getVoices();

    u.voice = voices.find(v =>
        v.lang.toLowerCase().startsWith('sv')
    ) || null;

    window.speechSynthesis.speak(u);
}

async function send(text) {
    if (!text.trim() || busy) return;

    if (text.trim().toLowerCase() === 'rensa minnet') {
        history = [];
        saveMemory();
        messages.replaceChildren();
        addMessage('jarvis', 'Mitt lokala minne är nu rensat.');
        $('#prompt').value = '';
        return;
    }

    busy = true;

    addMessage('user', text);
    $('#prompt').value = '';

    $('#statusline').textContent =
        'BEARBETAR INSTRUKTION';

    const pending = addMessage('jarvis', 'Analyserar…');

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
            throw new Error(data.detail || 'Okänt fel');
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

        $('#statusline').textContent =
            'REDO FÖR NÄSTA INSTRUKTION';

        speak(data.reply);

    } catch (e) {
        pending.textContent = e.message;

        $('#statusline').textContent =
            'KONTROLLERA SYSTEMINSTÄLLNINGAR';

    } finally {
        busy = false;
    }
}

$('#chat-form').addEventListener('submit', e => {
    e.preventDefault();
    send($('#prompt').value);
});

function updateClock() {
    $('#clock').textContent =
        new Date().toLocaleTimeString('sv-SE');
}

updateClock();
setInterval(updateClock, 1000);

const SpeechRecognition =
    window.SpeechRecognition ||
    window.webkitSpeechRecognition;

if (SpeechRecognition) {
    const rec = new SpeechRecognition();

    rec.lang = 'sv-SE';
    rec.interimResults = false;

    rec.onstart = () => {
        $('#statusline').textContent = 'LYSSNAR…';
    };

    rec.onresult = e => {
        const text = e.results[0][0].transcript;
        $('#prompt').value = text;
        send(text);
    };

    rec.onerror = () => {
        $('#statusline').textContent =
            'MIKROFONEN KUNDE INTE ANVÄNDAS';
    };

    rec.onend = () => {
        if ($('#statusline').textContent === 'LYSSNAR…') {
            $('#statusline').textContent = 'JARVIS VÄNTAR';
        }
    };

    $('#mic').addEventListener('click', () => {
        if (!busy) rec.start();
    });

} else {
    $('#mic').disabled = true;
    $('#mic').title = 'Röstinmatning stöds inte';
}
