self.addEventListener('push', event => {
  const data = event.data ? event.data.json() : {}
  event.waitUntil(self.registration.showNotification(data.title || 'ระบบแลกเปลี่ยนเวร', { body: data.body || '', icon: 'logo-512.png', badge: 'logo-512.png', tag: data.tag }))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(client => client.url.startsWith(self.registration.scope))
    return open ? open.focus() : self.clients.openWindow(self.registration.scope)
  }))
})
