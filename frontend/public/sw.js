/* DevOps Insight AI background notification worker. Keep this file dependency-free. */
self.addEventListener("push", (event) => {
  const raw = event.data ? event.data.text() : "";
  let payload = {};
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    payload = {
      title: "DevOps Insight AI",
      body: raw || "A new workspace update is available.",
    };
  }

  const title = typeof payload.title === "string" ? payload.title.slice(0, 100) : "DevOps Insight AI";
  const body = typeof payload.body === "string" ? payload.body.slice(0, 240) : "A new workspace update is available.";
  const url = typeof payload.url === "string" ? payload.url : "/dashboard";
  const safeUrl = (() => {
    try {
      const parsed = new URL(url, self.location.origin);
      return parsed.origin === self.location.origin ? parsed.pathname + parsed.search + parsed.hash : "/dashboard";
    } catch {
      return "/dashboard";
    }
  })();

  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: "/favicon.ico",
    badge: "/favicon.ico",
    tag: typeof payload.tag === "string" ? payload.tag.slice(0, 128) : "devops-insight-update",
    data: { url: safeUrl },
    renotify: false,
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = event.notification?.data?.url;
  const url = typeof target === "string" && target.startsWith("/") ? new URL(target, self.location.origin).toString() : new URL("/dashboard", self.location.origin).toString();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.startsWith(self.location.origin) && "focus" in client) {
        await client.focus();
        if ("navigate" in client && client.url !== url) await client.navigate(url);
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
