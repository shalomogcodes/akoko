const CACHE_NAME = "akoko-daily-v20";
const PENDING_ACTIONS_CACHE = "akoko-pending-actions";
const APP_ASSETS = [
    "./",
    "./index.html",
    "./style.css",
    "./script.js",
    "./manifest.json",
    "./favicon.ico",
    "./icon.svg",
    "./icon-192.png",
    "./icon-512.png"
];

self.addEventListener("install", function(event) {
    event.waitUntil(
        caches.open(CACHE_NAME).then(function(cache) {
            return cache.addAll(APP_ASSETS);
        }).catch(function() {})
    );
    self.skipWaiting();
});

self.addEventListener("activate", function(event) {
    event.waitUntil(
        caches.keys().then(function(keys) {
            return Promise.all(
                keys.filter(function(key) {
                    return key !== CACHE_NAME;
                }).map(function(key) {
                    return caches.delete(key);
                })
            );
        }).then(function() {
            return self.clients.claim();
        })
    );
});

self.addEventListener("fetch", function(event) {
    if (event.request.method !== "GET") return;
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin) return;
    if (url.pathname.startsWith("/api/")) return;

    event.respondWith(
        fetch(event.request).then(function(response) {
            if (response && response.status === 200) {
                const clone = response.clone();
                caches.open(CACHE_NAME).then(function(cache) {
                    cache.put(event.request, clone);
                });
            }
            return response;
        }).catch(function() {
            return caches.match(event.request).then(function(cached) {
                if (cached) return cached;
                if (event.request.mode === "navigate") {
                    return caches.match("./index.html");
                }
            });
        })
    );
});

function buildSwNotificationActions(allowDone) {
    const actions = [
        { action: "snooze-5", title: "⏰ +5m" }
    ];
    if (allowDone) {
        actions.push({ action: "done", title: "✅ Done" });
    }
    actions.push({ action: "cancel", title: "✖ Cancel" });
    actions.push({ action: "snooze-10", title: "⏰ +10m" });

    const maxActions = (typeof Notification !== "undefined" && typeof Notification.maxActions === "number" && Notification.maxActions > 0)
        ? Notification.maxActions
        : actions.length;
    return actions.slice(0, maxActions);
}

self.addEventListener("push", function(event) {
    let payload = {};
    if (event.data) {
        try {
            payload = event.data.json();
        } catch (e) {
            payload = { body: event.data.text() };
        }
    }

    const title = payload.title || "⏰ akoko-daily";
    const options = {
        body: payload.body || "It's time for this activity!",
        icon: "./icon-192.png",
        badge: "./icon-192.png",
        vibrate: [250, 150, 250],
        tag: payload.tag || "akoko-push",
        renotify: true,
        requireInteraction: true,
        actions: payload.tag === "akoko-test-push" ? [] : buildSwNotificationActions(!payload.hasIncompleteChecklist),
        data: {
            url: payload.url || "./",
            deviceId: payload.deviceId || "",
            uid: payload.uid || "",
            reminderId: payload.reminderId || "",
            activityKey: payload.activityKey || "",
            tag: payload.tag || "akoko-push"
        }
    };

    event.waitUntil(
        self.registration.showNotification(title, options)
    );
});

async function queuePendingNotificationAction(entry) {
    try {
        const cache = await caches.open(PENDING_ACTIONS_CACHE);
        const reqUrl = `/_akoko_pending_action_${Date.now()}_${Math.random().toString(36).slice(2)}.json`;
        await cache.put(
            new Request(reqUrl),
            new Response(JSON.stringify(entry), {
                headers: { "Content-Type": "application/json" }
            })
        );
    } catch (e) {}
}

self.addEventListener("notificationclick", function(event) {
    event.notification.close();
    const data = event.notification.data || {};
    const targetUrl = data.url || "./";
    const action = event.action || "";

    const msg = {
        type: "AKOKO_NOTIFY_ACTION",
        action: action || "open",
        uid: data.uid || "",
        activityKey: data.activityKey || "",
        reminderId: data.reminderId || "",
        tag: event.notification.tag || data.tag || "",
        actionAt: Date.now()
    };

    if (action === "snooze-5" || action === "snooze-10" || action === "done" || action === "cancel") {
        event.waitUntil((async function() {
            const clientList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });

            if (clientList.length > 0) {
                clientList[0].postMessage(msg);
                if (action === "cancel" && clientList.length > 1) {
                    for (let i = 1; i < clientList.length; i++) {
                        clientList[i].postMessage(msg);
                    }
                }
                if (data.deviceId && (data.uid || data.reminderId || data.activityKey)) {
                    try {
                        await fetch("/api/push-action", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                                deviceId: data.deviceId,
                                uid: data.uid || "",
                                reminderId: data.reminderId || data.activityKey,
                                action: action
                            })
                        });
                    } catch (e) {}
                }
                return;
            }

            await queuePendingNotificationAction(msg);
            if (data.deviceId && (data.uid || data.reminderId || data.activityKey)) {
                try {
                    await fetch("/api/push-action", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            deviceId: data.deviceId,
                            uid: data.uid || "",
                            reminderId: data.reminderId || data.activityKey,
                            action: action
                        })
                    });
                } catch (e) {}
            }
        })());
        return;
    }

    const isTestNotification = msg.tag === "akoko-test-push" || msg.tag === "akoko-test-notify";
    event.waitUntil((async function() {
        const clientList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        if (!isTestNotification && (msg.uid || msg.activityKey || msg.reminderId || msg.tag)) {
            if (clientList.length > 0) {
                clientList[0].postMessage(msg);
            } else {
                await queuePendingNotificationAction(msg);
            }
        }
        for (const client of clientList) {
            if ("focus" in client) {
                return client.focus();
            }
        }
        if (self.clients.openWindow) {
            return self.clients.openWindow(targetUrl);
        }
    })());
});
