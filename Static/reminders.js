(() => {
    'use strict';
    const storageKey = 'jarvis_notification_code_v1';
    const token = () => { try { return localStorage.getItem(storageKey) || ''; } catch { return ''; } };
    function remember(value) { try { if (value) localStorage.setItem(storageKey, value); else localStorage.removeItem(storageKey); } catch {} }
    window.JarvisReminders = { token };
    const section = document.querySelector('#reminders-panel');
    if (!section) return;
    const button = section.querySelector('#reminders-toggle');
    const settings = section.querySelector('#reminders-settings');
    const code = section.querySelector('#reminders-code');
    const connect = section.querySelector('#reminders-connect');
    const enable = section.querySelector('#reminders-enable');
    const disable = section.querySelector('#reminders-disable');
    const info = section.querySelector('#reminders-status');
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    let reg = null, publicKey = null, subscription = null, currentCode = token();
    const say = text => { info.textContent = text; };
    const setActive = active => { button.textContent = active ? 'NOTISER • PÅ' : 'NOTISER'; button.setAttribute('aria-expanded', String(!settings.hidden)); };
    const decodeKey = str => Uint8Array.from(atob((str + '='.repeat((4 - str.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    async function api(path, method = 'GET', payload) {
        const r = await fetch('/api/reminders/' + path, { method, headers: { Authorization: 'Bearer ' + currentCode, 'Content-Type': 'application/json' }, body: payload === undefined ? undefined : JSON.stringify(payload) });
        let data; try { data = await r.json(); } catch { throw new Error('Notissystemet kunde inte nås.'); }
        if (!r.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Notissystemet kunde inte nås.');
        return data;
    }
    const swReady = supported ? navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(async r => { await navigator.serviceWorker.ready; return r; }).catch(() => null) : Promise.resolve(null);
    async function prepare(value, quiet = false) {
        currentCode = value;
        enable.hidden = true;
        disable.hidden = true;
        if (!quiet) say('Ansluter notissystemet…');
        connect.disabled = true;
        try {
            publicKey = (await api('key')).public_key;
            if (!publicKey) throw new Error('Notissystemet är inte redo.');
            // Save authorization only after server validation. The code never enters chat history.
            remember(currentCode);
            code.value = '';
            code.hidden = true;
            connect.hidden = true;
            if (!supported) { say('Påminnelser kan skapas här, men aktivera pushnotiser på din iPhone via JARVIS på hemskärmen.'); return; }
            reg = await swReady;
            if (!reg) throw new Error('Kunde inte starta notiser. Öppna JARVIS på hemskärmen och försök igen.');
            subscription = await reg.pushManager.getSubscription();
            if (subscription && Notification.permission === 'granted') {
                await api('subscribe', 'POST', subscription.toJSON());
                setActive(true);
                disable.hidden = false;
                say('Notiser aktiva på denna enhet.');
            } else {
                setActive(false);
                enable.hidden = false;
                say('Tryck på Tillåt notiser.');
            }
        } catch(e) {
            code.hidden = false;
            connect.hidden = false;
            say(e.message);
        } finally { connect.disabled = false; }
    }
    button.addEventListener('click', () => {
        settings.hidden = !settings.hidden;
        button.setAttribute('aria-expanded', String(!settings.hidden));
        if (!settings.hidden && !currentCode) say('Ange din privata aktiveringskod. På iPhone: öppna JARVIS från hemskärmen.');
    });
    connect.addEventListener('click', () => {
        const value = code.value.trim() || token();
        if (!value) return say('Ange din aktiveringskod.');
        prepare(value);
    });
    enable.addEventListener('click', async () => {
        if (!reg || !publicKey) return say('Anslut med din aktiveringskod först.');
        enable.disabled = true;
        try {
            // Must be called directly from a click for iOS Home Screen apps.
            const pending = reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(publicKey) });
            subscription = await pending;
            await api('subscribe', 'POST', subscription.toJSON());
            setActive(true);
            enable.hidden = true;
            disable.hidden = false;
            say('Notiser aktiva på denna enhet.');
        } catch(e) {
            // If push permission is blocked, do not claim notifications are active.
            say(Notification.permission === 'denied' ? 'Notiser är blockerade. Tillåt JARVIS under iPhones Inställningar → Notiser.' : 'Kunde inte aktivera notiser. Öppna appen från hemskärmen och försök igen.');
        } finally { enable.disabled = false; }
    });
    disable.addEventListener('click', async () => {
        disable.disabled = true;
        try {
            if (subscription) {
                await api('unsubscribe', 'POST', { endpoint: subscription.endpoint });
                await subscription.unsubscribe();
            }
            subscription = null;
            setActive(false);
            enable.hidden = false;
            disable.hidden = true;
            say('Notiser avstängda på denna enhet.');
        } catch (e) { say(e.message); } finally { disable.disabled = false; }
    });
    if (currentCode) prepare(currentCode, true);
})();
