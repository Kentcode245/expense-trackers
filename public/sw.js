self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(clients.claim()))

self.addEventListener('push', function (event) {
  let data = { title: 'Expense Tracker 🐸', body: "Haven't logged any expenses today! Tap to add your spending." }

  if (event.data) {
    const text = event.data.text()
    try {
      data = { ...data, ...JSON.parse(text) }
    } catch {
      data.body = text
    }
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/frog_logo_192.png',
      badge: '/frog_logo_192.png',
      vibrate: [200, 100, 200],
      data: {
        url: data.url || '/'
      }
    })
  )
})

self.addEventListener('notificationclick', function (event) {
  event.notification.close()
  const targetUrl = event.notification.data?.url || '/'

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      // If your standalone app is already open, focus it instead of opening a new tab
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i]
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          client.navigate(targetUrl)
          return client.focus()
        }
      }
      // Otherwise, open a new standalone window
      if (clients.openWindow) {
        return clients.openWindow(targetUrl)
      }
    })
  )
})