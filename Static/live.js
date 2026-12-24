(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const connectBtn = $('connect'), muteBtn = $('mute'), endBtn = $('end'), resumeBtn = $('resume');
  const remote = $('remote'), status = $('status'), hint = $('hint'), caption = $('caption');
  let session = null;
  let serial = 0;
  let state = 'idle';
  const names = {idle:'Starta ett livesamtal',connecting:'Ansluter…',listening:'Jag lyssnar',thinking:'Tänker…',speaking:'JARVIS pratar',searching:'Kollar upp det…',muted:'Mikrofonen är tyst',error:'Anslutningen avbröts'};
  function update(mode, info) {
    state = mode;
    document.body.dataset.state = mode;
    status.textContent = names[mode] || mode;
    hint.textContent = info || (mode === 'listening' || mode === 'speaking' ? 'Prata fritt – du kan avbryta JARVIS.' : mode === 'muted' ? 'Slå på mikrofonen när du vill fortsätta.' : mode === 'connecting' ? 'Tillåt mikrofonen om iPhone frågar.' : 'Ett samtal, utan att trycka för varje fråga.');
    $('connection').textContent = session?.ready ? 'LIVE' : mode === 'connecting' ? 'ANSLUTER' : 'OFFLINE';
    connectBtn.disabled = !!session;
    connectBtn.textContent = session ? (session.ready ? 'Samtal pågår' : 'Ansluter…') : 'Starta samtal';
    muteBtn.disabled = !session?.ready;
    endBtn.disabled = !session;
    muteBtn.setAttribute('aria-pressed', String(!!session?.muted));
    $('mute-label').textContent = session?.muted ? 'Slå på' : 'Mikrofon';
    $('privacy').textContent = session ? (session.muted ? 'Mikrofonen är av. Samtalet är fortfarande anslutet.' : session.ready ? 'Mikrofonen är på. Avsluta samtalet när du är klar.' : 'Ansluter mikrofonen…') : 'Mikrofonen är av. Liveläget använder internet och din AI-tjänst.';
  }
  function live(s) { return session === s && !s.closed; }
  function send(s, event) {
    if (!live(s) || s.dc?.readyState !== 'open') return false;
    try { s.dc.send(JSON.stringify(event)); return true; } catch { return false; }
  }
  function clearCaption() { caption.textContent = ''; caption.hidden = true; }
  function showCaption(text) { if (typeof text !== 'string' || !text.trim()) return; caption.textContent = text; caption.hidden = false; }
  function dispose(s, mode = 'idle', info = '') {
    if (!s || session !== s) return;
    s.closed = true; session = null;
    clearTimeout(s.limit); clearTimeout(s.handshake); clearTimeout(s.disconnectTimer);
    s.abort.abort();
    for (const controller of s.tools) controller.abort();
    try { s.dc?.close(); } catch {}
    try { s.pc?.close(); } catch {}
    s.stream?.getTracks().forEach(t => t.stop());
    try { remote.pause(); remote.srcObject = null; } catch {}
    resumeBtn.hidden = true;
    if (mode === 'idle') clearCaption();
    update(mode, info);
  }
  async function enableAudio(s) {
    if (!live(s)) return;
    try { await remote.play(); if (live(s)) resumeBtn.hidden = true; }
    catch { if (live(s)) resumeBtn.hidden = false; }
  }
  function ready(s) {
    if (!live(s) || s.ready || s.dc?.readyState !== 'open' || s.pc?.connectionState !== 'connected') return;
    s.ready = true;
    clearTimeout(s.handshake);
    update(s.muted ? 'muted' : 'listening');
    s.limit = setTimeout(() => dispose(s, 'idle', 'Samtalet avslutades efter 20 minuter. Starta igen när du vill.'), 20 * 60 * 1000);
  }
  async function invokeTools(s, items) {
    const calls = items.filter(item => item?.type === 'function_call' && typeof item.call_id === 'string' && !s.seen.has(item.call_id));
    if (!calls.length || !live(s)) return;
    const turn = s.turn;
    s.toolActive = true;
    update('searching');
    for (const item of calls) {
      s.seen.add(item.call_id);
      let output = {reply:'Verktyget kunde inte genomföras.'};
      const abort = new AbortController();
      s.tools.add(abort);
      const timeout = setTimeout(() => abort.abort(), 25000);
      try {
        if (item.name !== 'full_assistant') throw new Error('Unknown tool');
        const args = JSON.parse(item.arguments || '{}');
        if (typeof args.message !== 'string' || !args.message.trim() || args.message.length > 4000) throw new Error('Invalid input');
        const r = await fetch('/api/chat', {
          method:'POST', headers:{'Content-Type':'application/json'}, signal:abort.signal,
          body:JSON.stringify({message:args.message, history:[], spoken_mode:true, reminder_token:window.JarvisReminders?.token() || ''})
        });
        if (!r.ok) throw new Error('Tool HTTP error');
        const data = await r.json();
        if (typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('No answer');
        output = {reply:data.reply.slice(0,8000)};
      } catch {
        output = {reply:'Jag kunde inte få svar från den vanliga assistenten. Jag kan inte bekräfta en åtgärd.'};
      } finally {
        clearTimeout(timeout); s.tools.delete(abort);
      }
      if (!live(s)) return;
      send(s, {type:'conversation.item.create', item:{type:'function_call_output', call_id:item.call_id, output:JSON.stringify(output)}});
    }
    s.toolActive = false;
    // Do not speak over a new user turn. The tool result is still in the realtime context.
    if (live(s) && s.turn === turn) {
      update('thinking');
      send(s, {type:'response.create'});
    }
  }
  function onEvent(s, raw) {
    if (!live(s)) return;
    let event; try { event = JSON.parse(raw); } catch { return; }
    switch(event.type) {
      case 'session.created':
      case 'session.updated':
        ready(s); break;
      case 'input_audio_buffer.speech_started':
        s.turn++; s.userSpeaking = true; s.audioPlaying = false; clearCaption();
        update(s.muted ? 'muted' : 'listening'); break;
      case 'input_audio_buffer.speech_stopped':
        s.userSpeaking = false; update('thinking'); break;
      case 'response.created':
        if (!s.userSpeaking) update('thinking'); break;
      case 'output_audio_buffer.started':
        s.audioPlaying = true; update('speaking'); break;
      case 'output_audio_buffer.stopped':
      case 'output_audio_buffer.cleared':
        s.audioPlaying = false;
        if (!s.toolActive) update(s.muted ? 'muted' : 'listening');
        break;
      case 'response.output_audio_transcript.done':
        if (event.transcript) showCaption(event.transcript);
        break;
      case 'response.done': {
        const response = event.response || {};
        const items = Array.isArray(response.output) ? response.output : [];
        if (response.status === 'completed' && items.some(item => item.type === 'function_call')) {
          invokeTools(s, items).catch(() => { if (live(s)) update('listening','Verktyget svarade inte. Försök igen.'); });
        } else if (response.status === 'failed' || response.status === 'incomplete') {
          if (!s.userSpeaking && !s.audioPlaying) update('listening','Svaret avbröts. Du kan fråga igen.');
        } else if (!s.audioPlaying && !s.toolActive && !s.userSpeaking) {
          update(s.muted ? 'muted' : 'listening');
        }
        break;
      }
      case 'error':
        if (live(s)) update(s.muted ? 'muted' : 'listening','Ett röstfel uppstod. Prova att prata igen eller starta om samtalet.');
        break;
    }
  }
  async function start() {
    if (session) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection !== 'function') { update('error','Den här webbläsaren stöder inte live-mikrofon. Öppna sidan i Safari.'); return; }
    const s = {id:++serial,closed:false,ready:false,muted:false,abort:new AbortController(),tools:new Set(),seen:new Set(),turn:0,userSpeaking:false,toolActive:false,audioPlaying:false};
    session = s; clearCaption(); update('connecting');
    s.handshake = setTimeout(() => dispose(s,'error','Anslutningen tog för lång tid. Försök igen.'), 30000);
    try {
      s.stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
      if (!live(s)) { s.stream.getTracks().forEach(t=>t.stop()); return; }
      const pc = new RTCPeerConnection(); s.pc = pc;
      pc.ontrack = event => {
        if (!live(s)) return;
        remote.srcObject = event.streams[0] || new MediaStream([event.track]);
        enableAudio(s);
      };
      pc.onconnectionstatechange = () => {
        if (!live(s)) return;
        if (pc.connectionState === 'connected') { clearTimeout(s.disconnectTimer); ready(s); }
        else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') dispose(s,'error','Liveanslutningen tappades. Starta samtalet igen.');
        else if (pc.connectionState === 'disconnected') {
          clearTimeout(s.disconnectTimer);
          s.disconnectTimer = setTimeout(() => { if (live(s) && pc.connectionState === 'disconnected') dispose(s,'error','Nätverket tappades. Starta om samtalet.'); }, 5000);
        }
      };
      for (const track of s.stream.getAudioTracks()) pc.addTrack(track,s.stream);
      s.dc = pc.createDataChannel('oai-events');
      s.dc.onopen = () => ready(s);
      s.dc.onmessage = event => onEvent(s,event.data);
      s.dc.onclose = () => { if (live(s)) dispose(s,'error','Livekanalen stängdes. Starta om.'); };
      const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
      const response = await fetch('/api/live-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sdp:offer.sdp}),signal:s.abort.signal});
      if (!response.ok) {
        let detail = 'Rösttjänsten kunde inte ansluta.';
        try { const data=await response.json(); if (typeof data.detail === 'string') detail=data.detail; } catch {}
        throw new Error(detail);
      }
      const answer = await response.text();
      if (!live(s)) return;
      if (!answer.startsWith('v=0')) throw new Error('Ogiltigt svar från rösttjänsten.');
      await pc.setRemoteDescription({type:'answer',sdp:answer});
      ready(s);
    } catch (e) {
      if (!live(s)) return;
      let info='Röstanslutningen misslyckades. Försök igen.';
      if (e.name==='NotAllowedError') info='Tillåt mikrofonen för sidan och försök igen.';
      else if (e.name==='NotFoundError') info='Ingen mikrofon hittades.';
      else if (e.message && e.name==='Error') info=e.message;
      dispose(s,'error',info);
    }
  }
  connectBtn.addEventListener('click', start);
  endBtn.addEventListener('click', () => dispose(session));
  resumeBtn.addEventListener('click', () => { if (session) enableAudio(session); });
  muteBtn.addEventListener('click', () => {
    const s=session; if (!s?.ready) return;
    s.muted=!s.muted; s.stream.getAudioTracks().forEach(t=>{t.enabled=!s.muted;});
    update(s.muted?'muted':s.audioPlaying?'speaking':'listening');
  });
  window.addEventListener('pagehide', () => dispose(session));
  update('idle');

  // Explicit vocal-shortcut launch only; a normal visit never opens the mic.
  const launch = new URL(window.location.href);
  if (launch.searchParams.get('start') === '1') {
    launch.searchParams.delete('start');
    // Consume the wake command so a reload does not silently reopen the microphone.
    try { window.history.replaceState(null, '', launch.pathname + launch.search + launch.hash); } catch {}
    if (!document.hidden) start();
  }

  // Decorative state-reactive particle sphere; only visuals, no synthetic audio.
  const canvas=$('visual'), ctx=canvas.getContext('2d');
  if (ctx) {
    const points=Array.from({length:680},(_,i)=>{const y=1-2*i/679, r=Math.sqrt(1-y*y), a=i*2.39996323; return {x:r*Math.cos(a),y,z:r*Math.sin(a),s:.45+Math.random()*.9};});
    let w=0,h=0; const core=canvas.parentElement;
    function resize(){const rect=canvas.getBoundingClientRect(), dpr=Math.min(devicePixelRatio||1,2); w=rect.width;h=rect.height;canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);}
    resize(); window.addEventListener('resize',resize);
    let angle=0, last=0;
    const colors={idle:'56,180,220',connecting:'86,220,255',listening:'101,255,195',thinking:'244,190,113',searching:'183,152,255',speaking:'139,223,255',muted:'144,160,177',error:'255,119,119'};
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function draw(ms){requestAnimationFrame(draw);if(document.hidden||core.dataset.neural==='true'||!w||!h){last=ms;return;}const dt=Math.min(.05,(ms-(last||ms))/1000);last=ms;angle+=reduced?0:dt*(state==='thinking'||state==='searching'?.8:.2);const active=state==='speaking'||state==='listening';const color=colors[state]||colors.idle, rad=Math.min(w,h)*.237*(1+(active&&!reduced?.035*Math.sin(ms/170):0));ctx.clearRect(0,0,w,h);ctx.globalCompositeOperation='lighter';const c=Math.cos(angle),s=Math.sin(angle);for(const p of points){const x=p.x*c-p.z*s,z=p.x*s+p.z*c;const scale=3.5/(3.5-z);const opacity=.16+.5*(z+1)/2;ctx.fillStyle='rgba('+color+','+opacity+')';ctx.beginPath();ctx.arc(w/2+x*rad*scale,h/2+p.y*rad*scale,p.s*scale,0,Math.PI*2);ctx.fill();}ctx.globalCompositeOperation='source-over';}
    requestAnimationFrame(draw);
  }
})();

