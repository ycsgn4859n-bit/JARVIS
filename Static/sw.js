// Notification-only service worker. Never caches private pages or chat data.
self.addEventListener('install', event => { event.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', event => { event.waitUntil(self.clients.claim()); });
self.addEventListener('push', event => {
    let data = {};
    try { data = event.data ? event.data.json() : {}; } catch (_) {}
    event.waitUntil(self.registration.showNotification('J.A.R.V.I.S.', {
        body: typeof data.body === 'string' ? data.body.slice(0, 500) : 'Du har en påminnelse, sir.',
        tag: typeof data.tag === 'string' ? data.tag : 'jarvis-reminder',
        data: { url: '/' }
    }));
});
self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const app = windows.find(client => new URL(client.url).origin === self.location.origin);
        if (app) return app.focus();
        return self.clients.openWindow('/');
    })());
});
