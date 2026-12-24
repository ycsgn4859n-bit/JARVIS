(() => {
    'use strict';

    const $ = s => document.querySelector(s);
    const messages = $('#messages');
    const prompt = $('#prompt');
    const wrap = $('.orb-wrap');
    const mic = $('#mic');
    const status = $('#statusline');

    const colors = {
        idle: '#54ddff',
        listening: '#46ffad',
        thinking: '#ffb347',
        searching: '#b478ff',
        speaking: '#54ddff',
        error: '#ff4545'
    };

    let history = [];
    let busy = false;
    let wakeOn = false;
    let liveOn = false;
    let liveEpoch = 0;
    let liveDeadline = 0;
    const LIVE_IDLE_MS = 60000;
    let session = null;
    let restart = null;

    let voiceBusy = false;
    let voiceId = 0;
    let voiceWatchdog = null;
    let fallbackWatchdog = null;
    let controller = null;
    let audio = null;
    let audioURL = null;

    let ac = null;
    let analyser = null;
    let source = null;
    let bufferSource = null;
    let streamPlayer = null;
    let samples = null;
    let level = 0;

    const SR =
        window.SpeechRecognition ||
        window.webkitSpeechRecognition;

    /* SYSTEMLÄGEN */

    function state(mode, text) {
        document.body.dataset.state = mode;

        document.body.style.setProperty(
            '--cyan',
            colors[mode] || colors.idle
        );

        status.textContent = text;
        status.style.color =
            colors[mode] || colors.idle;
    }

    /* HEJ JARVIS */

    const toggle = document.createElement('button');
    const liveToggle = document.createElement('button');
    const voiceControls = document.createElement('div');
    voiceControls.className = 'voice-controls';
    voiceControls.setAttribute('role', 'group');
    voiceControls.setAttribute('aria-label', 'Röstlägen');
    for (const button of [toggle, liveToggle]) {
        button.type = 'button';
        button.disabled = !SR;
        button.className = 'voice-mode';
        voiceControls.append(button);
    }
    ($('.voice-hint') || status).after(voiceControls);

    function updateToggle() {
        toggle.textContent = !SR
            ? 'RÖSTAKTIVERING STÖDS INTE'
            : wakeOn ? 'HEJ JARVIS • PÅ' : 'HEJ JARVIS • AV';
        liveToggle.textContent = !SR ? 'SAMTALSLÄGE STÖDS INTE'
            : liveOn ? 'AVSLUTA SAMTAL' : 'STARTA SAMTAL';
        toggle.setAttribute('aria-pressed', String(wakeOn));
        liveToggle.setAttribute('aria-pressed', String(liveOn));
        liveToggle.title = liveOn
            ? 'Avsluta lyssning och ljud'
            : 'Prata vidare automatiskt efter varje svar';
        mic.setAttribute('aria-label', liveOn ? 'Avsluta samtal' : 'Aktivera mikrofon');
        document.body.dataset.live = String(liveOn);
    }

    updateToggle();

    function cancelMic() {
        clearTimeout(restart);
        restart = null;

        if (!session) return;

        const old = session;
        session = null;

        clearTimeout(old.timer);

        try {
            old.rec.abort();
        } catch (_) {}
    }

    function endLive(message = 'SAMTALET AVSLUTAT') {
        liveOn = false;
        liveEpoch++;
        liveDeadline = 0;
        cancelMic();
        stopVoice();
        updateToggle();
        if (!document.hidden) state('idle', message);
    }

    function standby() {
        if (document.hidden || busy || voiceBusy || session) return;

        if (liveOn && Date.now() >= liveDeadline) {
            endLive('SAMTALET AVSLUTAT • INAKTIVITET');
            return;
        }

        state('idle', liveOn
            ? 'SAMTALSLÄGE • VÄNTAR PÅ MIKROFON'
            : wakeOn ? 'VÄNTAR PÅ HEJ JARVIS' : 'INVÄNTAR INSTRUKTION');

        clearTimeout(restart);
        restart = null;
        if (liveOn || wakeOn) {
            restart = setTimeout(() => {
                restart = null;
                if (liveOn) startMic('live');
                else if (wakeOn) startMic('wake');
            }, 550);
        }
    }

    function disableWake(message) {
        const wasLive = liveOn;
        wakeOn = false;
        liveOn = false;
        liveEpoch++;
        liveDeadline = 0;
        cancelMic();
        if (wasLive) stopVoice();
        updateToggle();

        if (message) {
            state('error', message);
        } else if (!busy && !voiceBusy) {
            standby();
        }
    }

    function enableLive() {
        if (!SR || document.hidden || busy || liveOn) return;
        unlockAudio();
        const hadSession = !!session;
        cancelMic();
        stopVoice();
        wakeOn = false;
        liveOn = true;
        liveEpoch++;
        liveDeadline = Date.now() + LIVE_IDLE_MS;
        updateToggle();
        if (hadSession) standby();
        else startMic('live');
    }

    // Exact local control phrases are handled here, not by the model.
    function voiceControl(raw) {
        const text = raw.toLocaleLowerCase('sv-SE')
            .trim().replace(/[.!?]+$/, '')
            .replace(/^(?:hej[ ,]+)?(?:jarvis|järvis|javis)[ ,:]+/, '')
            .replace(/\s+/g,' ').trim();
        if (/^(?:starta|aktivera|börja|sätt på) (?:ett )?(?:samtal(?:et|släge|släget)?|live[- ]?samtal)$/.test(text)) {
            if (!SR) state('error', 'SAMTALSLÄGE STÖDS INTE');
            else if (!liveOn) enableLive();
            else standby();
            return true;
        }
        if (/^(?:(?:avsluta|stoppa|stäng av) (?:samtal(?:et|släge|släget)?|live[- ]?samtal)|sluta lyssna|tack det räcker)$/.test(text) && liveOn) {
            endLive();
            return true;
        }
        return false;
    }

    function startMic(mode) {
        if (
            !SR ||
            session ||
            busy ||
            voiceBusy ||
            document.hidden
        ) return;

        if (mode === 'wake' && !wakeOn) return;
        if (mode === 'live') {
            if (!liveOn) return;
            if (Date.now() >= liveDeadline) {
                endLive('SAMTALET AVSLUTAT • INAKTIVITET');
                return;
            }
        }

        clearTimeout(restart);
        restart = null;

        const rec = new SR();

        const s = {
            rec,
            mode,
            text: '',
            error: '',
            timer: null
        };

        session = s;

        rec.lang = 'sv-SE';
        rec.continuous = false;
        rec.interimResults = false;

        rec.onstart = () => {
            if (session !== s) return;

            state(
                mode === 'wake' ? 'idle' : 'listening',
                mode === 'wake'
                    ? 'LYSSNAR EFTER HEJ JARVIS'
                    : mode === 'live' ? 'SAMTALSLÄGE • LYSSNAR…' : 'LYSSNAR PÅ INSTRUKTION…'
            );
        };

        rec.onresult = e => {
            if (session !== s) return;

            for (
                let i = e.resultIndex;
                i < e.results.length;
                i++
            ) {
                if (e.results[i].isFinal) {
                    s.text +=
                        e.results[i][0].transcript + ' ';
                }
            }

            if (s.text.trim()) {
                try {
                    rec.stop();
                } catch (_) {}
            }
        };

        rec.onerror = e => {
            if (session === s) {
                s.error = e.error || 'unknown';
            }
        };

        rec.onend = () => {
            if (session !== s) return;

            clearTimeout(s.timer);
            session = null;

            if (document.hidden) return;

            if (
                s.error &&
                !['no-speech', 'aborted'].includes(s.error)
            ) {
                disableWake(
                    'MIKROFONFEL – AKTIVERA IGEN'
                );
                return;
            }

            const text = s.text.trim();

            if (!text) {
                standby();
                return;
            }

            if (mode !== 'wake') {
                send(text);
                return;
            }

            const match = text.match(
                /^\s*(?:hej|hey|hejsan)[\s,]+(?:jarvis|järvis|javis)\b[\s,.:!?-]*/i
            );

            if (!match) {
                standby();
                return;
            }

            const command = text
                .slice(match[0].length)
                .trim();

            if (command) {
                send(command);
                return;
            }

            state('listening', 'JARVIS AKTIVERAD');

            speak('Ja, sir?', () => {
                if (!wakeOn || document.hidden) {
                    standby();
                    return;
                }

                state(
                    'listening',
                    'VAD KAN JAG GÖRA FÖR DIG?'
                );

                restart = setTimeout(() => {
                    restart = null;

                    if (wakeOn) startMic('command');
                }, 500);
            });
        };

        try {
            rec.start();

            s.timer = setTimeout(() => {
                if (session === s) {
                    cancelMic();
                    standby();
                }
            }, mode === 'live' ? Math.min(25000, Math.max(100, liveDeadline - Date.now())) : mode === 'wake' ? 20000 : 15000);

            state(
                mode === 'wake' ? 'idle' : 'listening',
                'AKTIVERAR MIKROFON…'
            );

        } catch (_) {
            if (session === s) session = null;

            disableWake(
                'MIKROFONEN KUNDE INTE STARTA'
            );
        }
    }

    toggle.addEventListener('click', () => {
        if (wakeOn) {
            disableWake();
            return;
        }

        if (!SR || busy) return;

        const hadSession = !!session;
        if (liveOn) {
            endLive();
        } else if (voiceBusy) {
            return;
        }

        unlockAudio();

        cancelMic();

        wakeOn = true;

        updateToggle();
        if (hadSession) standby();
        else startMic('wake');
    });

    liveToggle.addEventListener('click', () => {
        if (liveOn) endLive();
        else enableLive();
    });

    mic.disabled = !SR;

    mic.addEventListener('click', () => {
        if (liveOn) {
            endLive();
            return;
        }
        if (busy || !SR) return;

        unlockAudio();

        if (session && session.mode !== 'wake') {
            cancelMic();
            standby();
            return;
        }

        const hadSession = !!session;

        cancelMic();
        stopVoice();

        if (hadSession) {
            restart = setTimeout(() => {
                restart = null;
                startMic('manual');
            }, 500);
        } else {
            startMic('manual');
        }
    });

    document.addEventListener(
        'visibilitychange',
        () => {
            if (document.hidden) disableWake();
        }
    );

    window.addEventListener('pagehide', () => {
        disableWake();
    });

    /* AUTOMATISK LJUDMOTOR */

    function unlockAudio() {
        try {
            const AC =
                window.AudioContext ||
                window.webkitAudioContext;

            if (!AC) return;

            if (!ac || ac.state === 'closed') {
                ac = new AC();
            }

            if (ac.state !== 'running') {
                return ac.resume().catch(() => {});
            }

        } catch (_) {}
    }

    document.addEventListener(
        'pointerdown',
        unlockAudio
    );

    document.addEventListener(
        'click',
        unlockAudio
    );

    document.addEventListener(
        'keydown',
        unlockAudio
    );

    function connectAnalyser(a) {
        if (
            !ac ||
            ac.state !== 'running' ||
            source
        ) return;

        try {
            analyser = ac.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = .8;

            samples = new Uint8Array(
                analyser.frequencyBinCount
            );

            analyser.connect(ac.destination);

            source = ac.createMediaElementSource(a);

            source.connect(analyser);

        } catch (_) {
            if (source) {
                try {
                    source.disconnect();
                    source.connect(ac.destination);
                } catch (_) {}
            }

            analyser = null;
            samples = null;
        }
    }

    function soundLevel() {
        if (
            analyser &&
            samples &&
            (streamPlayer?.playing || bufferSource || (audio && !audio.paused)) &&
            ac?.state === 'running'
        ) {
            analyser.getByteFrequencyData(samples);

            let sum = 0;

            for (let i = 0; i < 48; i++) {
                sum += samples[i];
            }

            level +=
                (sum / 48 / 255 - level) * .2;

        } else {
            level *= .9;
        }

        return level;
    }

    /* ENERGISFÄR */

    function initSphere() {
        if (!wrap) return;

        const c = document.createElement('canvas');
        const ctx = c.getContext('2d');

        if (!ctx) return;

        wrap.replaceChildren(c);

        wrap.style.cssText +=
            ';width:min(88vw,390px);height:min(88vw,390px);background:transparent;overflow:visible;transform:none;filter:none';

        c.style.cssText =
            'width:100%;height:100%;display:block;pointer-events:none';

        let w = 0;
        let h = 0;
        let rot = 0;
        let last = 0;

        function resize() {
            const r = wrap.getBoundingClientRect();

            const d = Math.min(
                devicePixelRatio || 1,
                2
            );

            w = r.width;
            h = r.height;

            c.width = Math.round(w * d);
            c.height = Math.round(h * d);

            ctx.setTransform(d, 0, 0, d, 0, 0);
        }

        resize();

        window.addEventListener('resize', resize);

        if (window.ResizeObserver) {
            new ResizeObserver(resize).observe(wrap);
        }

        const pts = Array.from({
            length: 2400
        }, (_, i) => {
            const y = 1 - i / 2399 * 2;

            const a =
                i * Math.PI * (3 - Math.sqrt(5));

            const r = Math.sqrt(1 - y * y);

            const d = .72 + Math.random() * .28;

            return [
                Math.cos(a) * r * d,
                y * d,
                Math.sin(a) * r * d,
                .4 + Math.random() * 1.3,
                Math.random() * 6.28,
                .5 + Math.random() * 2,
                Math.random()
            ];
        });

        const filaments = Array.from({
            length: 24
        }, () => [
            Math.random() * Math.PI,
            Math.random() * 6.28,
            .15 + Math.random() * .4,
            .8 + Math.random() * .22
        ]);

        const reduced = window.matchMedia(
            '(prefers-reduced-motion: reduce)'
        ).matches;

        function draw(ms) {
            requestAnimationFrame(draw);

            const dt = Math.min(
                (ms - (last || ms)) / 1000,
                .05
            );

            last = ms;

            if (document.hidden || !w || !h) return;

            const t = reduced ? 0 : ms / 1000;

            const mode = document.body.dataset.state;

            const hex = colors[mode] || colors.idle;

            const rgb = [1, 3, 5].map(i =>
                parseInt(hex.slice(i, i + 2), 16)
            ).join(',');

            const l = soundLevel();

            const energy = {
                idle: .05,
                listening: .16 + Math.sin(t * 5) * .05,
                thinking: .2,
                searching: .25,
                speaking: analyser?.fftSize
                    ? .08 + l * .65
                    : .12 + Math.sin(t * 12) * .06,
                error: .2
            }[mode] || .05;

            rot += (
                reduced ? 0 : ({
                    idle: .18,
                    listening: .4,
                    thinking: .85,
                    searching: 1.3,
                    speaking: .35 + l,
                    error: .7
                }[mode] || .18)
            ) * dt;

            const radius =
                Math.min(w, h) * .32 *
                (1 + energy * .18);

            const co = Math.cos(rot);
            const si = Math.sin(rot);

            function p(x, y, z) {
                const a = x * co - z * si;
                const b = x * si + z * co;

                const v =
                    y * Math.cos(.22) -
                    b * Math.sin(.22);

                const depth =
                    y * Math.sin(.22) +
                    b * Math.cos(.22);

                const k = 3.8 / (3.8 - depth);

                return [
                    w / 2 + a * radius * k,
                    h / 2 + v * radius * k,
                    depth,
                    k
                ];
            }

            ctx.clearRect(0, 0, w, h);

            const g = ctx.createRadialGradient(
                w / 2, h / 2, 0,
                w / 2, h / 2, radius * 1.6
            );

            g.addColorStop(
                0,
                'rgba(' + rgb + ',.16)'
            );

            g.addColorStop(
                .4,
                'rgba(' + rgb + ',.07)'
            );

            g.addColorStop(
                1,
                'rgba(' + rgb + ',0)'
            );

            ctx.fillStyle = g;
            ctx.fillRect(0, 0, w, h);

            ctx.globalCompositeOperation = 'lighter';

            for (const f of filaments) {
                ctx.beginPath();

                for (let j = 0; j <= 65; j++) {
                    const a =
                        j / 65 * Math.PI * 1.8;

                    const r = f[3] +
                        Math.sin(a * 5 + t * 2 + f[1]) *
                        (.04 + energy * .13);

                    const v = a + f[1] + t * f[2];

                    const q = p(
                        Math.cos(v) * r,
                        Math.sin(v) * Math.cos(f[0]) * r,
                        Math.sin(v) * Math.sin(f[0]) * r
                    );

                    if (j === 0) {
                        ctx.moveTo(q[0], q[1]);
                    } else {
                        ctx.lineTo(q[0], q[1]);
                    }
                }

                ctx.strokeStyle =
                    'rgba(' + rgb + ',' +
                    (.045 + energy * .16) + ')';

                ctx.lineWidth = .65;
                ctx.stroke();
            }

            for (const a of pts) {
                const f = 1 + Math.sin(
                    a[4] + t * a[5] + a[1] * 8
                ) * (.025 + energy * .13);

                const q = p(
                    a[0] * f,
                    a[1] * f,
                    a[2] * f
                );

                const dep = Math.max(
                    0,
                    Math.min(1, (q[2] + 1.2) / 2.4)
                );

                const alpha =
                    (.1 + dep * .7) *
                    (.75 + Math.sin(t * 3 + a[4]) * .25);

                const size =
                    a[3] * q[3] *
                    (1 + energy * .6);

                ctx.fillStyle =
                    'rgba(' + rgb + ',' + alpha + ')';

                ctx.beginPath();

                ctx.arc(
                    q[0], q[1], size,
                    0, Math.PI * 2
                );

                ctx.fill();

                if (a[6] > .97 && dep > .6) {
                    ctx.fillStyle =
                        'rgba(230,250,255,' +
                        alpha * .8 + ')';

                    ctx.beginPath();

                    ctx.arc(
                        q[0], q[1], size * .5,
                        0, Math.PI * 2
                    );

                    ctx.fill();
                }
            }

            ctx.globalCompositeOperation = 'source-over';

            document.querySelectorAll(
                '#waveform span'
            ).forEach((bar, i) => {
                if (
                    mode === 'speaking' &&
                    analyser &&
                    samples
                ) {
                    bar.style.animation = 'none';

                    bar.style.height =
                        (3 +
                            (samples[
                                Math.floor(i / 40 * 48)
                            ] || 0) / 255 * 30
                        ) + 'px';

                } else {
                    bar.style.removeProperty('animation');
                    bar.style.removeProperty('height');
                }
            });
        }

        requestAnimationFrame(draw);
    }

    /* MINNE */

    try {
        const saved = JSON.parse(
            localStorage.getItem('jarvis_history') || '[]'
        );

        if (Array.isArray(saved)) {
            history = saved.filter(m =>
                m &&
                ['user', 'assistant'].includes(m.role) &&
                typeof m.content === 'string'
            ).slice(-500);
        }
    } catch (_) {}

    function saveMemory() {
        try {
            localStorage.setItem(
                'jarvis_history',
                JSON.stringify(history)
            );
        } catch (_) {}
    }

    /* MEDDELANDEN */

    function add(who, text) {
        const d = document.createElement('div');
        const label = document.createElement('label');
        const p = document.createElement('p');

        d.className = 'msg ' + who;

        label.textContent =
            who === 'user' ? 'DU' : 'JARVIS';

        p.textContent = text;

        d.append(label, p);
        messages.append(d);

        messages.scrollTop = messages.scrollHeight;

        return p;
    }

    function safeURL(v) {
        try {
            const u = new URL(v);

            return ['https:', 'http:'].includes(
                u.protocol
            ) ? u.href : null;

        } catch (_) {
            return null;
        }
    }

    function link(url, title) {
        const a = document.createElement('a');

        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = title;

        a.style.cssText =
            'color:#b478ff;font-size:11px;overflow-wrap:anywhere';

        return a;
    }

    function render(
        p,
        text,
        citations,
        sources,
        web
    ) {
        const chars = Array.from(text);

        const valid = (
            Array.isArray(citations)
                ? citations : []
        ).filter(c =>
            c &&
            safeURL(c.url) &&
            Number.isInteger(c.start) &&
            Number.isInteger(c.end) &&
            c.start >= 0 &&
            c.end >= c.start &&
            c.end <= chars.length
        ).sort((a, b) => a.end - b.end);

        p.replaceChildren();

        let cursor = 0;

        const nums = new Map();

        for (const c of valid) {
            if (c.end < cursor) continue;

            const url = safeURL(c.url);

            p.append(document.createTextNode(
                chars.slice(cursor, c.end).join('')
            ));

            if (!nums.has(url)) {
                nums.set(url, nums.size + 1);
            }

            const a = link(
                url,
                ' [' + nums.get(url) + ']'
            );

            a.title = c.title || url;

            p.append(a);

            cursor = c.end;
        }

        p.append(document.createTextNode(
            chars.slice(cursor).join('')
        ));

        if (
            !web &&
            !(Array.isArray(sources) && sources.length)
        ) return;

        const d = document.createElement('div');

        d.style.cssText =
            'margin-top:12px;padding-top:10px;border-top:1px solid #b478ff44;color:#b478ff;font-size:10px';

        d.textContent = web
            ? 'GLOBAL NETWORK // WEBBSÖKNING'
            : 'KÄLLOR';

        const seen = new Set();

        for (const s of (
            Array.isArray(sources) ? sources : []
        )) {
            const url = s && safeURL(s.url);

            if (!url || seen.has(url)) continue;

            seen.add(url);

            const a = link(
                url,
                '↗ ' + (s.title || url)
            );

            a.style.display = 'block';
            a.style.padding = '5px 0';

            d.append(a);
        }

        if (!seen.size) {
            const note = document.createElement('div');

            note.textContent =
                'Inga separata källänkar returnerades.';

            d.append(note);
        }

        p.parentElement.append(d);

        messages.scrollTop = messages.scrollHeight;
    }

    for (const m of history) {
        const p = add(
            m.role === 'user' ? 'user' : 'jarvis',
            m.content
        );

        if (m.role === 'assistant') {
            render(
                p,
                m.content,
                m.citations,
                m.sources,
                m.web_used
            );
        }
    }

    /* STOPPA RÖST */

    function stopVoice() {
        voiceId++;
        voiceBusy = false;
        clearTimeout(voiceWatchdog);
        clearTimeout(fallbackWatchdog);
        voiceWatchdog = null;
        fallbackWatchdog = null;

        if (controller) {
            controller.abort();
            controller = null;
        }

        if (audio) {
            audio.onended = null;
            audio.onerror = null;
            audio.onplaying = null;

            audio.pause();
            audio.removeAttribute('src');
            audio.load();

            audio = null;
        }

        if (streamPlayer) {
            streamPlayer.stop();
            streamPlayer = null;
        }

        if (bufferSource) {
            bufferSource.onended = null;

            try {
                bufferSource.stop();
            } catch (_) {}

            try {
                bufferSource.disconnect();
            } catch (_) {}

            bufferSource = null;
        }

        if (source) {
            try {
                source.disconnect();
            } catch (_) {}

            source = null;
        }

        if (analyser) {
            try {
                analyser.disconnect();
            } catch (_) {}

            analyser = null;
        }

        samples = null;
        level = 0;

        if (audioURL) {
            URL.revokeObjectURL(audioURL);
            audioURL = null;
        }

        if ('speechSynthesis' in window) {
            window.speechSynthesis.cancel();
        }
    }

    /* AUTOMATISK CEDAR AI-RÖST */

    async function speak(raw, done = standby) {
        cancelMic();
        stopVoice();

        voiceBusy = true;

        const id = voiceId;

        // Don't leave a failed playback/session permanently waiting with the mic off.
        if (liveOn) voiceWatchdog = setTimeout(() => {
            if (id === voiceId && liveOn) {
                endLive('SAMTALET AVSLUTAT • RÖSTEN SVARADE INTE');
            }
        }, 120000);

        const text = raw
            .replace(
                /\[([^\]]+)\]\(https?:\/\/[^)]+\)/g,
                '$1'
            )
            .replace(/https?:\/\/[^\s]+/g, '')
            .replace(/[*#`_]/g, '')
            .replace(/\[\d+\]/g, '')
            .trim();

        function finish() {
            if (id !== voiceId) return;

            stopVoice();
            if (liveOn) liveDeadline = Date.now() + LIVE_IDLE_MS;
            done();
        }

        let fallingBack = false;

        function fallback() {
            if (
                id !== voiceId ||
                fallingBack
            ) return;

            fallingBack = true;

            if (audio) {
                audio.onended = null;
                audio.onerror = null;
                audio.onplaying = null;

                audio.pause();
            }

            if (!('speechSynthesis' in window)) {
                disableWake(
                    'RÖSTEN KUNDE INTE SPELAS'
                );

                stopVoice();
                return;
            }

            const u = new SpeechSynthesisUtterance(text);

            u.lang = 'sv-SE';
            u.rate = .9;
            u.pitch = .8;

            u.voice = window.speechSynthesis
                .getVoices()
                .find(v =>
                    v.lang.toLowerCase().startsWith('sv')
                ) || null;

            u.onstart = () => {
                clearTimeout(fallbackWatchdog);
                fallbackWatchdog = null;
                if (id === voiceId) {
                    state(
                        'speaking',
                        'JARVIS TALAR // RESERVRÖST'
                    );
                }
            };

            u.onend = finish;
            u.onerror = () => {
                if (id !== voiceId) return;
                if (liveOn) endLive('SAMTALET AVSLUTAT • RÖSTFEL');
                else finish();
            };
            if (liveOn) fallbackWatchdog = setTimeout(() => {
                if (id === voiceId && liveOn) endLive('SAMTALET AVSLUTAT • LJUD BLOCKERAT');
            }, 8000);

            try {
                window.speechSynthesis.speak(u);
            } catch (_) {
                finish();
            }
        }

        if (!text) {
            finish();
            return;
        }

        state('thinking', 'ANSLUTER AI-RÖST');

        // Start playing PCM as the Cedar model produces audio, rather than waiting
        // for the completed WAV. The previous endpoint remains for older browsers.
        if (window.JarvisVoiceStream && ac && ac.state !== 'closed' &&
            typeof ReadableStream !== 'undefined' && typeof TextDecoder !== 'undefined') {
            if (ac.state !== 'running') {
                try {
                    await Promise.race([
                        Promise.resolve(unlockAudio()),
                        new Promise(resolve => setTimeout(resolve, 900))
                    ]);
                } catch (_) {}
            }
            if (id !== voiceId) return;
            if (ac.state === 'running') {
                let player = null;
                try {
                    analyser = ac.createAnalyser();
                    analyser.fftSize = 256;
                    analyser.smoothingTimeConstant = .8;
                    samples = new Uint8Array(analyser.frequencyBinCount);
                    analyser.connect(ac.destination);
                    controller = new AbortController();
                    player = window.JarvisVoiceStream.create(ac, analyser, () => {
                        if (id === voiceId) state('speaking', 'JARVIS TALAR // AI STREAM');
                    });
                    streamPlayer = player;
                    await player.play(Array.from(text).slice(0,4000).join(''), controller.signal);
                    if (id === voiceId) finish();
                    return;
                } catch (e) {
                    if (id !== voiceId) return;
                    const started = player?.started;
                    player?.stop();
                    streamPlayer = null;
                    controller?.abort();
                    controller = null;
                    if (analyser) {
                        try { analyser.disconnect(); } catch (_) {}
                        analyser = null;
                    }
                    samples = null;
                    if (started) {
                        // Never repeat partially played audio or wake the mic on a broken stream.
                        if (liveOn) endLive('SAMTALET AVSLUTAT • RÖSTSTRÖMMEN AVBRÖTS');
                        else {
                            stopVoice();
                            disableWake('RÖSTSTRÖMMEN AVBRÖTS – SVARET FINNS I CHATTEN');
                        }
                        return;
                    }
                    // If the stream fails before audio starts, use the device voice,
                    // not a second paid request to generate the same response.
                    state('thinking', 'AKTIVERAR RESERVRÖST');
                    fallback();
                    return;
                }
            }
        }

        state('thinking', 'GENERERAR AI-RÖST');
        controller = new AbortController();

        try {
            const r = await fetch('/api/speech', {
                method: 'POST',

                headers: {
                    'Content-Type': 'application/json'
                },

                signal: controller.signal,

                body: JSON.stringify({
                    text: Array.from(text)
                        .slice(0, 4000)
                        .join('')
                })
            });

            if (id !== voiceId) return;

            if (!r.ok) {
                throw Error('AI-röst saknas');
            }

            const blob = await r.blob();

            if (id !== voiceId) return;

            if (!blob.type.startsWith('audio/')) {
                throw Error('Ogiltigt ljud');
            }

            controller = null;

            /* SPELA AUTOMATISKT VIA WEB AUDIO */

            if (ac && ac.state !== 'closed') {
                try {
                    const bytes = await blob.arrayBuffer();

                    if (id !== voiceId) return;

                    const buffer =
                        await ac.decodeAudioData(bytes);

                    if (id !== voiceId) return;

                    if (ac.state !== 'running') {
                        await Promise.race([
                            unlockAudio(),
                            new Promise(resolve =>
                                setTimeout(resolve, 900)
                            )
                        ]);
                    }

                    if (id !== voiceId) return;

                    if (ac.state === 'running') {
                        analyser = ac.createAnalyser();

                        analyser.fftSize = 256;

                        analyser.smoothingTimeConstant = .8;

                        samples = new Uint8Array(
                            analyser.frequencyBinCount
                        );

                        bufferSource =
                            ac.createBufferSource();

                        bufferSource.buffer = buffer;

                        bufferSource.connect(analyser);

                        analyser.connect(
                            ac.destination
                        );

                        bufferSource.onended = finish;

                        bufferSource.start();

                        state(
                            'speaking',
                            'JARVIS TALAR // AI VOICE'
                        );

                        return;
                    }

                } catch (_) {
                    if (id !== voiceId) return;

                    if (bufferSource) {
                        bufferSource.onended = null;

                        try {
                            bufferSource.stop();
                        } catch (_) {}

                        try {
                            bufferSource.disconnect();
                        } catch (_) {}

                        bufferSource = null;
                    }

                    if (analyser) {
                        try {
                            analyser.disconnect();
                        } catch (_) {}

                        analyser = null;
                    }

                    samples = null;
                }
            }

            /* RESERVUPPSPELNING */

            audioURL = URL.createObjectURL(blob);

            audio = new Audio(audioURL);

            connectAnalyser(audio);

            audio.onplaying = () => {
                if (id === voiceId) {
                    state(
                        'speaking',
                        'JARVIS TALAR // AI VOICE'
                    );
                }
            };

            audio.onended = finish;
            audio.onerror = fallback;

            try {
                await audio.play();

            } catch (e) {
                if (id !== voiceId) return;

                if (e.name === 'NotAllowedError') {

                    if (liveOn) {
                        fallback();
                        return;
                    }

                    state(
                        'idle',
                        'LJUDET BLOCKERAT – TRYCK PÅ KÄRNAN'
                    );
                } else {
                    throw e;
                }
            }

        } catch (e) {
            if (
                id === voiceId &&
                e.name !== 'AbortError'
            ) {
                fallback();
            }
        }
    }

    /* MANUELL RESERVLÖSNING */

    if (wrap) {
        wrap.addEventListener('click', async () => {
            unlockAudio();

            if (
                !audio ||
                !audio.paused ||
                busy ||
                session
            ) return;

            try {
                if (!source) {
                    connectAnalyser(audio);
                }

                await audio.play();

            } catch (_) {
                state(
                    'error',
                    'TRYCK PÅ KÄRNAN IGEN'
                );
            }
        });
    }

    /* AI OCH INTERNET */

    async function send(raw) {
        const text = raw.trim();

        if (!text) return;
        if (voiceControl(text)) {
            prompt.value = '';
            return;
        }
        if (busy) return;

        const wasLive = liveOn;
        const turnEpoch = liveEpoch;
        if (liveOn) liveDeadline = Date.now() + LIVE_IDLE_MS;

        cancelMic();
        stopVoice();
        unlockAudio();

        prompt.value = '';

        if (text.toLowerCase() === 'rensa minnet') {
            history = [];

            saveMemory();

            messages.replaceChildren();

            add(
                'jarvis',
                'Mitt lokala minne är nu rensat.'
            );

            standby();
            return;
        }

        busy = true;

        add('user', text);

        state(
            'thinking',
            'BEARBETAR INSTRUKTION'
        );

        const pending = add(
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
                    reminder_token: window.JarvisReminders?.token() || "",

                    history: history
                        .slice(-20)
                        .map(m => ({
                            role: m.role,
                            content: m.content
                        }))
                })
            });

            const data = await r.json();

            if (!r.ok) {
                throw Error(
                    data.detail || 'Okänt fel'
                );
            }

            if (typeof data.reply !== 'string') {
                throw Error('Ogiltigt AI-svar');
            }

            const entry = {
                role: 'assistant',

                content: data.reply,

                sources: Array.isArray(data.sources)
                    ? data.sources : [],

                citations: Array.isArray(data.citations)
                    ? data.citations : [],

                web_used: data.web_used === true
            };

            render(
                pending,
                entry.content,
                entry.citations,
                entry.sources,
                entry.web_used
            );

            history.push({
                role: 'user',
                content: text
            }, entry);

            history = history.slice(-500);

            saveMemory();

            messages.scrollTop =
                messages.scrollHeight;

            if (entry.web_used) {
                state(
                    'searching',
                    'GLOBAL NETWORK // SEARCH COMPLETE'
                );

                await new Promise(resolve =>
                    setTimeout(resolve, 1200)
                );
            }

            busy = false;

            // Ending a live call suppresses late audio and never reopens its mic.
            if (wasLive && (!liveOn || turnEpoch !== liveEpoch)) {
                if (!document.hidden) state('idle', 'SAMTALET AVSLUTAT');
            } else {
                speak(entry.content);
            }

        } catch (e) {
            pending.textContent = e.message;

            busy = false;

            disableWake(
                'KONTROLLERA SYSTEMINSTÄLLNINGAR'
            );
        }
    }

    /* SKICKA MEDDELANDEN */

    $('#chat-form').addEventListener(
        'submit',
        e => {
            e.preventDefault();

            send(prompt.value);
        }
    );

    /* SYSTEMKLOCKA */

    function clock() {
        $('#clock').textContent =
            new Date().toLocaleTimeString('sv-SE');
    }

    clock();

    setInterval(clock, 1000);

    standby();

    try {
        initSphere();
    } catch (e) {
        console.warn('Energisfär:', e);
    }

})();


