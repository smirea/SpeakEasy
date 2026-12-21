self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));

self.addEventListener("activate", event => {
  // Push can be enabled on a tab that predates the service worker.
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", event => {
  if (!event.data) return;
  let payload;
  try {
    payload = event.data.json();
  } catch {
    return;
  }
  const { title, body, space, channel, seq, url } = payload ?? {};
  if (!title) return;
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: space + "/" + channel + "/" + seq,
      data: { url: url ?? "/?w=" + encodeURIComponent(space) + "&c=" + encodeURIComponent(channel) },
      icon: "/icon-192.png",
    }),
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = event.notification.data?.url ?? "/";
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const targetUrl = new URL(url, self.location.origin);
      const tab = tabs.find(client => client.url === targetUrl.href) ?? tabs[0];
      if (tab) {
        try {
          if (tab.url !== targetUrl.href) {
            tab.postMessage({ type: "navigate", url: targetUrl.pathname + targetUrl.search + targetUrl.hash });
          }
          return await tab.focus();
        } catch {
          // A tab can close or leave the app between matchAll and focus.
        }
      }
      return self.clients.openWindow(targetUrl.href);
    })(),
  );
});
