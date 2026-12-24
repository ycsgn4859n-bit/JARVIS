/* Progressive 24 kHz mono PCM playback. No audio is stored in this module. */
(() => {
    'use strict';
    function create(context, destination, onStart) {
        const sampleRate = 24000;
        const minimumBytes = 9600; // 200 ms initial jitter buffer
        let pending = new Uint8Array(0);
        let nextTime = 0, bytesReceived = 0;
        let started = false, ended = false, stopped = false;
        let reader = null, settle = null, waitTimer = null;
        const nodes = new Set();

        function disposeNodes() {
            for (const node of nodes) {
                node.onended = null;
                try { node.stop(); } catch (_) {}
                try { node.disconnect(); } catch (_) {}
            }
            nodes.clear();
        }
        function stop() {
            stopped = true;
            clearTimeout(waitTimer);
            if (reader) reader.cancel().catch(() => {});
            disposeNodes();
            pending = new Uint8Array(0);
            if (settle) settle();
        }
        function checkDone() {
            if (ended && nodes.size === 0 && settle) settle();
        }
        function flush(final = false) {
            if (stopped || (!final && pending.length < minimumBytes)) return;
            const size = pending.length - pending.length % 2;
            if (!size) return;
            const pcm = new DataView(pending.buffer, pending.byteOffset, size);
            const buffer = context.createBuffer(1, size / 2, sampleRate);
            const floats = buffer.getChannelData(0);
            for (let i = 0; i < floats.length; i++) {
                floats[i] = pcm.getInt16(i * 2, true) / 32768;
            }
            pending = pending.slice(size);
            const node = context.createBufferSource();
            node.buffer = buffer;
            node.connect(destination);
            // Maintain gapless sample order. Rebuffer only when already underrun.
            if (!started || nextTime <= context.currentTime) {
                nextTime = context.currentTime + 0.09;
            }
            const at = nextTime;
            nextTime += buffer.duration;
            nodes.add(node);
            node.onended = () => {
                nodes.delete(node);
                try { node.disconnect(); } catch (_) {}
                checkDone();
            };
            node.start(at);
            if (!started) {
                started = true;
                onStart();
            }
        }
        function add(delta) {
            if (typeof delta !== 'string' || delta.length > 1000000) throw Error('Ogiltigt ljudsegment');
            const decoded = atob(delta);
            bytesReceived += decoded.length;
            if (bytesReceived > 12000000) throw Error('Röstströmmen är för lång');
            const joined = new Uint8Array(pending.length + decoded.length);
            joined.set(pending);
            for (let i = 0; i < decoded.length; i++) joined[pending.length + i] = decoded.charCodeAt(i);
            pending = joined;
            flush();
        }
        async function play(text, signal) {
            const onAbort = () => stop();
            signal.addEventListener('abort', onAbort, { once:true });
            try {
                if (signal.aborted) throw new DOMException('Avbruten', 'AbortError');
                const response = await fetch('/api/speech/stream', {
                    method:'POST', headers:{'Content-Type':'application/json'},
                    body:JSON.stringify({text}), signal
                });
                if (!response.ok || !response.body?.getReader ||
                    !response.headers.get('content-type')?.includes('application/x-ndjson')) {
                    throw Error('Röstströmmen kunde inte öppnas');
                }
                reader = response.body.getReader();
                const decoder = new TextDecoder();
                let rest = '';
                let complete = false;
                function consume(line) {
                    if (!line.trim()) return;
                    if (line.length>1000000) throw Error('För stort ljudsegment');
                    const frame = JSON.parse(line);
                    if (frame.error) throw Error('Röstströmmen avbröts');
                    if (frame.audio) add(frame.audio);
                    if (frame.done === true) complete = true;
                }
                while (!complete && !stopped) {
                    const {value, done} = await reader.read();
                    if (done) {
                        rest += decoder.decode();
                        if (rest.trim()) consume(rest);
                        break;
                    }
                    rest += decoder.decode(value,{stream:true});
                    let i;
                    while ((i = rest.indexOf('\n')) !== -1) {
                        const line = rest.slice(0,i);
                        rest = rest.slice(i+1);
                        consume(line);
                        if (complete) break;
                    }
                    if (rest.length>1000000) throw Error('För stort ljudsegment');
                }
                if (stopped || signal.aborted) throw new DOMException('Avbruten','AbortError');
                if (!complete || bytesReceived === 0 || bytesReceived % 2) throw Error('Ofullständig röstström');
                flush(true);
                if (!started) throw Error('Inget ljud');
                ended = true;
                if (nodes.size) await new Promise(resolve => {
                    settle = resolve;
                    waitTimer = setTimeout(() => {
                        stop();
                    }, Math.max(20000,(nextTime-context.currentTime)*1000+20000));
                    checkDone();
                });
                if (stopped || signal.aborted) throw Error('Ljuduppspelningen avbröts');
            } catch (e) {
                stop();
                throw e;
            } finally {
                clearTimeout(waitTimer);
                signal.removeEventListener('abort', onAbort);
                if (reader) {
                    try { await reader.cancel(); } catch (_) {}
                    try { reader.releaseLock(); } catch (_) {}
                    reader = null;
                }
            }
        }
        return {
            play, stop,
            get started() { return started; },
            get playing() { return started && nodes.size > 0 && !stopped; }
        };
    }
    window.JarvisVoiceStream = { create };
})();
