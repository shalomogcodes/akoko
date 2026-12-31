const { isRedisConfigured, redisCommand, redisPipeline, readJsonBody } = require("../lib/redis");

const DEVICE_TTL_SECONDS = 90 * 24 * 60 * 60;
const SENT_RETENTION_MS = 48 * 60 * 60 * 1000;
const MAX_REMINDERS = 500;

function isValidSubscription(sub) {
    return Boolean(
        sub &&
        typeof sub === "object" &&
        typeof sub.endpoint === "string" &&
        sub.endpoint.startsWith("https://") &&
        sub.keys &&
        typeof sub.keys.p256dh === "string" &&
        typeof sub.keys.auth === "string"
    );
}

module.exports = async function handler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return res.status(405).json({ error: "Method not allowed" });
    }

    if (!isRedisConfigured()) {
        return res.status(503).json({ ok: false, error: "Redis storage not configured" });
    }

    try {
        const body = await readJsonBody(req);
        const deviceId = typeof body.deviceId === "string" ? body.deviceId.trim() : "";
        if (!/^[a-zA-Z0-9_-]{8,80}$/.test(deviceId)) {
            return res.status(400).json({ ok: false, error: "Invalid deviceId" });
        }

        const deviceKey = `akoko:device:${deviceId}`;

        if (body.action === "unsubscribe") {
            await redisPipeline([
                ["SREM", "akoko:devices", deviceId],
                ["DEL", deviceKey]
            ]);
            return res.status(200).json({ ok: true, unsubscribed: true });
        }

        if (!isValidSubscription(body.subscription)) {
            return res.status(400).json({ ok: false, error: "Invalid push subscription" });
        }

        const now = Date.now();
        const existingRaw = await redisCommand(["GET", deviceKey]);
        let existingSentMap = {};

        if (typeof existingRaw === "string" && existingRaw) {
            try {
                const parsed = JSON.parse(existingRaw);
                if (parsed && parsed.sentMap && typeof parsed.sentMap === "object") {
                    for (const [id, ts] of Object.entries(parsed.sentMap)) {
                        if (typeof ts === "number" && now - ts < SENT_RETENTION_MS) {
                            existingSentMap[id] = ts;
                        }
                    }
                }
            } catch (e) {}
        }

        const incoming = Array.isArray(body.reminders) ? body.reminders : [];
        const normalizedReminders = [];

        for (const item of incoming) {
            if (!item || typeof item !== "object") continue;
            const id = typeof item.id === "string" ? item.id.slice(0, 220) : "";
            const title = typeof item.title === "string" ? item.title.slice(0, 160) : "";
            const triggerAt = Number(item.triggerAt);
            const dueAt = Number(item.dueAt);

            if (!id || !title || !Number.isFinite(triggerAt)) continue;
            if (triggerAt < now - SENT_RETENTION_MS) continue;

            const alreadySentAt = existingSentMap[id] || null;
            normalizedReminders.push({
                id,
                uid: typeof item.uid === "string" ? item.uid.slice(0, 100) : "",
                activityKey: typeof item.activityKey === "string" ? item.activityKey.slice(0, 220) : id,
                title,
                body: typeof item.body === "string" ? item.body.slice(0, 300) : "It's time for this activity!",
                tag: typeof item.tag === "string" ? item.tag.slice(0, 160) : id,
                hasIncompleteChecklist: Boolean(item.hasIncompleteChecklist),
                triggerAt,
                dueAt: Number.isFinite(dueAt) ? dueAt : triggerAt,
                sentAt: alreadySentAt
            });

            if (normalizedReminders.length >= MAX_REMINDERS) break;
        }

        const record = {
            subscription: body.subscription,
            updatedAt: now,
            reminders: normalizedReminders,
            sentMap: existingSentMap
        };

        await redisPipeline([
            ["SET", deviceKey, JSON.stringify(record), "EX", String(DEVICE_TTL_SECONDS)],
            ["SADD", "akoko:devices", deviceId]
        ]);

        return res.status(200).json({ ok: true, count: normalizedReminders.length });
    } catch (error) {
        console.error("push-sync error:", error);
        return res.status(500).json({ ok: false, error: "Failed to sync push reminders" });
    }
};
