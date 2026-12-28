self.addEventListener('push', function (event) {
  if (event.data) {
    const data = event.data.json();
    const options = {
      body: data.body,
      icon: '/pic1.jpg',
      badge: '/pic1.jpg',
      vibrate: [100, 50, 100],
    };
    // iOS REQUIRES showing a notification immediately on push, or it revokes permission
    event.waitUntil(self.registration.showNotification(data.title, options));
  }
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  event.waitUntil(clients.openWindow('/'));
});
