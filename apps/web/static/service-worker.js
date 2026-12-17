self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));

self.addEventListener("activate", event => {
  // Push can be enabled on a tab that predates the service worker.
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", event => {
  if (!event.data) return;
  const { title, body, space, channel, seq } = event.data.json();
  const url = "/?w=" + encodeURIComponent(space) + "&c=" + encodeURIComponent(channel);
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: space + "/" + channel + "/" + seq,
      data: { url },
      icon: "/icon-192.png",
    }),
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const { url } = event.notification.data;
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: "window" });
      const href = new URL(url, self.location.origin).href;
      const tab = tabs.find(client => client.url === href) ?? tabs[0];
      if (tab) {
        try {
          const target = tab.url === href ? tab : await tab.navigate(href);
          if (target) return await target.focus();
        } catch {
          // A tab can close or leave the app between matchAll and navigate.
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
