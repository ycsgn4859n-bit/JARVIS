(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const boot = $('boot-screen');
    if (!reduced) {
        try {
            if (!sessionStorage.getItem('jarvis_9_boot')) {
                sessionStorage.setItem('jarvis_9_boot', '1');
                boot.hidden = false;
                setTimeout(() => { boot.hidden = true; }, 750);
            }
        } catch (_) {}
    }

    const waveform = $('waveform');
    for (let i = 0; i < 41; i++) {
        const bar = document.createElement('span');
        bar.style.setProperty('--i', i);
        bar.style.setProperty('--height', (7 + 23 * Math.pow(Math.sin(Math.PI * (i + 1) / 42), 1.4) * (.7 + .3 * Math.cos(i * 2))) + 'px');
        waveform.append(bar);
    }

    const health = $('health-status');
    let checking = false;
    function connection(online, label) {
        health.dataset.online = online;
        $('health-label').textContent = label;
    }
    async function checkHealth() {
        if (checking) return;
        if (!navigator.onLine) { connection('offline', 'Offline'); return; }
        checking = true;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        try {
            const response = await fetch('/health', {cache:'no-store', signal:controller.signal});
            const data = await response.json();
            if (!response.ok || data.status !== 'online') throw new Error('Unavailable');
            connection('online','Online');
        } catch (_) { connection('offline', 'Ingen kontakt'); }
        finally { clearTimeout(timeout); checking = false; }
    }
    checkHealth();
    window.addEventListener('offline', () => connection('offline','Offline'));
    window.addEventListener('online', checkHealth);
    setInterval(() => { if (!document.hidden) checkHealth(); }, 300000);

    const dateFormat = new Intl.DateTimeFormat('sv-SE', {weekday:'short', day:'numeric', month:'long'});
    function updateDate() { $('local-date').textContent = dateFormat.format(new Date()); }
    updateDate();
    setInterval(updateDate, 60000);

    const modes = {idle:'VILOLÄGE',listening:'LYSSNAR',thinking:'BEARBETAR',searching:'SÖKER',speaking:'TALAR',error:'SYSTEMFEL'};
    function updateMode() {
        const state = document.body.dataset.state;
        const status = $('statusline').textContent;
        $('mode-label').textContent = modes[state] || modes.idle;
        $('voice-state').textContent = state === 'speaking'
            ? (status.includes('RESERVRÖST') ? 'RESERVRÖST' : status.includes('STREAM') ? 'STRÖMMAR LJUD' : 'RÖST AKTIV')
            : state === 'listening' ? 'MIKROFON AKTIV' : 'RÖST VÄNTAR';
    }
    new MutationObserver(updateMode).observe(document.body,{attributes:true,attributeFilter:['data-state']});
    new MutationObserver(updateMode).observe($('statusline'),{childList:true,characterData:true,subtree:true});
    updateMode();

    const messages = $('messages');
    const latest = $('jump-latest');
    function updateConversation() {
        const count = messages.childElementCount;
        $('conversation-area').dataset.hasMessages = String(count > 0);
        $('conversation-count').textContent = count ? count + (count === 1 ? ' meddelande' : ' meddelanden') : 'Ingen konversation ännu';
        latest.disabled = count === 0;
    }
    new MutationObserver(updateConversation).observe(messages,{childList:true});
    updateConversation();
    latest.addEventListener('click', () => messages.scrollTo({top:messages.scrollHeight,behavior:reduced?'auto':'smooth'}));
    for (const button of document.querySelectorAll('[data-command]')) {
        button.addEventListener('click', () => {
            $('prompt').value = button.dataset.command;
            $('chat-form').requestSubmit();
        });
    }

    const focus = $('focus-mode');
    focus.addEventListener('click', () => {
        const active=document.body.dataset.focus!=='true';
        document.body.dataset.focus=String(active);
        focus.setAttribute('aria-pressed',String(active));
        focus.setAttribute('aria-label',active?'Avsluta kärnläge':'Aktivera kärnläge');
        focus.title=active?'Avsluta kärnläge':'Kärnläge';
        requestAnimationFrame(() => { messages.scrollTop=messages.scrollHeight; });
    });

    function resize() {
        const height = Math.round(window.visualViewport?.height || window.innerHeight);
        document.documentElement.style.setProperty('--visual-height', height+'px');
        document.body.dataset.compact = String(window.innerWidth <= 820 && height <= 610);
        document.body.dataset.keyboard = String(window.innerWidth <= 820 && height <= 420);
    }
    resize();
    window.addEventListener('resize',resize);
    window.visualViewport?.addEventListener('resize',resize);
})();

