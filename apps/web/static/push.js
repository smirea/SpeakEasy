self.addEventListener("push", event => {
  if (!event.data) return;
  const {title,body,space,channel,seq} = event.data.json();
  const url = "/?w="+encodeURIComponent(space)+"&c="+encodeURIComponent(channel);
  event.waitUntil(self.registration.showNotification(title, {
    body,tag:space+"/"+channel+"/"+seq,data:{url},icon:"/icon-192.png",
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const { url } = event.notification.data;
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type:"window", includeUncontrolled:true });
    const href = new URL(url,self.location.origin).href;
    const tab = tabs.find(client => client.url === href) ?? tabs[0];
    if (tab) {
      if (tab.url !== href) await tab.navigate(href);
      return tab.focus();
    }
    return self.clients.openWindow(url);
  })());
});
