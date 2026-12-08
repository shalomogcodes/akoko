const { readJsonBody } = require("../lib/redis");
const { getConfiguredWebPush } = require("../lib/webpush");

module.exports = async function handler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return res.status(405).json({ error: "Method not allowed" });
    }

    const webpush = getConfiguredWebPush();
    if (!webpush) {
        return res.status(503).json({ ok: false, error: "VAPID keys not configured on server" });
    }

    try {
        const body = await readJsonBody(req);
        const subscription = body && body.subscription;
        if (!subscription || !subscription.endpoint) {
            return res.status(400).json({ ok: false, error: "Missing push subscription" });
        }

        const payload = JSON.stringify({
            title: "🔔 akoko-daily",
            body: "Background push notifications are active even when you exit the app!",
            tag: "akoko-test-push",
            url: "/"
        });

        await webpush.sendNotification(subscription, payload);
        return res.status(200).json({ ok: true });
    } catch (error) {
        const status = error && error.statusCode;
        if (status === 404 || status === 410) {
            return res.status(410).json({ ok: false, error: "Push subscription expired" });
        }
        console.error("push-test error:", error);
        return res.status(500).json({ ok: false, error: "Failed to send test push" });
    }
};
