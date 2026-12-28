// Shows the daily push notification and opens the site when it is tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'Daily vulnerabilities report', {
    body: d.body || 'Today’s update is ready.', icon: 'icon-192.png', tag: 'daily'
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.openWindow(self.registration.scope));
});
