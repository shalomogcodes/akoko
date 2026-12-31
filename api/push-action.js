const { isRedisConfigured, redisCommand, readJsonBody } = require("../lib/redis");

const DEVICE_TTL_SECONDS = 90 * 24 * 60 * 60;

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
        const uid = typeof body.uid === "string" ? body.uid.trim() : "";
        const reminderId = typeof body.reminderId === "string" ? body.reminderId.trim() : "";
        const action = typeof body.action === "string" ? body.action.trim() : "";

        if (!/^[a-zA-Z0-9_-]{8,80}$/.test(deviceId) || (!reminderId && !uid)) {
            return res.status(400).json({ ok: false, error: "Invalid deviceId or reminderId" });
        }

        const deviceKey = `akoko:device:${deviceId}`;
        const raw = await redisCommand(["GET", deviceKey]);
        if (!raw || typeof raw !== "string") {
            return res.status(200).json({ ok: true, found: false });
        }

        const record = JSON.parse(raw);
        if (!record || !Array.isArray(record.reminders)) {
            return res.status(200).json({ ok: true, found: false });
        }

        const now = Date.now();
        const sentMap = record.sentMap && typeof record.sentMap === "object" ? record.sentMap : {};
        let updated = false;
        const matchesReminder = (reminder) => Boolean(
            reminder && (
                (uid && reminder.uid === uid) ||
                (reminderId && (reminder.id === reminderId || reminder.activityKey === reminderId))
            )
        );

        if (action === "snooze-5" || action === "snooze-10") {
            const mins = action === "snooze-5" ? 5 : 10;
            const nextTriggerAt = now + mins * 60000;
            for (const reminder of record.reminders) {
                if (matchesReminder(reminder)) {
                    reminder.triggerAt = nextTriggerAt;
                    reminder.dueAt = nextTriggerAt;
                    reminder.sentAt = null;
                    delete sentMap[reminder.id];
                    updated = true;
                }
            }
        } else if (action === "done" || action === "cancel" || action === "open") {
            for (const reminder of record.reminders) {
                if (matchesReminder(reminder)) {
                    reminder.sentAt = now;
                    sentMap[reminder.id] = now;
                    updated = true;
                }
            }
        }

        if (updated) {
            record.sentMap = sentMap;
            record.updatedAt = now;
            await redisCommand(["SET", deviceKey, JSON.stringify(record), "EX", String(DEVICE_TTL_SECONDS)]);
        }

        return res.status(200).json({ ok: true, updated });
    } catch (error) {
        console.error("push-action error:", error);
        return res.status(500).json({ ok: false, error: "Failed to process push action" });
    }
};
