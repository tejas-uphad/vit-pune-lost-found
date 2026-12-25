// Lightweight Service Worker for native device pop-up notifications & click-to-open chat.
// Intentionally does NOT cache /api/* or private student data.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const hash = data.matchId
    ? data.target === 'match'
      ? `#match-${data.matchId}`
      : `#chat-${data.matchId}`
    : '';
  const targetUrl = `/${hash}`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          client.postMessage({
            type: 'VIT_FIND_NOTIFICATION_CLICK',
            matchId: data.matchId || null,
            target: data.target || 'chat',
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
