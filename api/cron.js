const crypto = require("crypto");
const { isRedisConfigured, redisCommand, redisPipeline } = require("../lib/redis");
const { getConfiguredWebPush } = require("../lib/webpush");

const DEVICE_TTL_SECONDS = 90 * 24 * 60 * 60;
const STALE_CUTOFF_MS = 6 * 60 * 60 * 1000;
const SENT_RETENTION_MS = 48 * 60 * 60 * 1000;

function isAuthorizedCron(req) {
    const secret = (process.env.CRON_SECRET || "").trim();
    if (!secret) return true;

    const authHeader = String(req.headers.authorization || "");
    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const queryToken = req.query && typeof req.query.secret === "string" ? req.query.secret.trim() : "";
    const provided = bearerToken || queryToken;

    if (!provided || provided.length !== secret.length) {
        return false;
    }
    return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(secret));
}

module.exports = async function handler(req, res) {
    if (req.method !== "GET" && req.method !== "POST") {
        res.setHeader("Allow", "GET, POST");
        return res.status(405).json({ error: "Method not allowed" });
    }

    if (!isAuthorizedCron(req)) {
        return res.status(401).json({ ok: false, error: "Unauthorized" });
    }

    const webpush = getConfiguredWebPush();
    const hasRedis = isRedisConfigured();
    if (!webpush || !hasRedis) {
        return res.status(503).json({
            ok: false,
            error: "Server push configuration incomplete",
            hasVapid: Boolean(webpush),
            hasRedis
        });
    }

    try {
        const deviceIds = await redisCommand(["SMEMBERS", "akoko:devices"]);
        if (!Array.isArray(deviceIds) || deviceIds.length === 0) {
            return res.status(200).json({
                ok: true,
                checkedDevices: 0,
                sentCount: 0,
                skippedStale: 0,
                removedExpired: 0,
                failedCount: 0
            });
        }

        const rawRecords = await redisPipeline(
            deviceIds.map(id => ["GET", `akoko:device:${id}`])
        );

        const now = Date.now();
        let sentCount = 0;
        let skippedStale = 0;
        let removedExpired = 0;
        let failedCount = 0;
        const writeCommands = [];

        await Promise.allSettled(deviceIds.map(async (deviceId, idx) => {
            const raw = rawRecords[idx];
            const deviceKey = `akoko:device:${deviceId}`;

            if (!raw || typeof raw !== "string") {
                writeCommands.push(["SREM", "akoko:devices", deviceId]);
                return;
            }

            let record;
            try {
                record = JSON.parse(raw);
            } catch (e) {
                writeCommands.push(["SREM", "akoko:devices", deviceId]);
                writeCommands.push(["DEL", deviceKey]);
                return;
            }

            if (!record || !record.subscription || !Array.isArray(record.reminders)) {
                return;
            }

            const sentMap = record.sentMap && typeof record.sentMap === "object" ? record.sentMap : {};
            let dirty = false;
            let subscriptionExpired = false;

            for (const [sentId, ts] of Object.entries(sentMap)) {
                if (typeof ts !== "number" || now - ts > SENT_RETENTION_MS) {
                    delete sentMap[sentId];
                    dirty = true;
                }
            }

            for (const reminder of record.reminders) {
                if (subscriptionExpired) break;
                if (!reminder || reminder.sentAt || sentMap[reminder.id]) continue;
                if (typeof reminder.triggerAt !== "number" || now < reminder.triggerAt) continue;

                if (now - reminder.triggerAt > STALE_CUTOFF_MS) {
                    reminder.sentAt = now;
                    sentMap[reminder.id] = now;
                    skippedStale++;
                    dirty = true;
                    continue;
                }

                const payload = JSON.stringify({
                    title: reminder.title,
                    body: reminder.body || "It's time for this activity!",
                    tag: reminder.tag || reminder.id,
                    url: "/",
                    deviceId,
                    uid: reminder.uid || "",
                    reminderId: reminder.id,
                    activityKey: reminder.activityKey || reminder.id,
                    hasIncompleteChecklist: Boolean(reminder.hasIncompleteChecklist)
                });

                try {
                    await webpush.sendNotification(record.subscription, payload);
                    reminder.sentAt = now;
                    sentMap[reminder.id] = now;
                    sentCount++;
                    dirty = true;
                } catch (err) {
                    const status = err && err.statusCode;
                    if (status === 404 || status === 410) {
                        subscriptionExpired = true;
                        removedExpired++;
                    } else {
                        failedCount++;
                        console.error("Push send error for", deviceId, err && err.message);
                    }
                }
            }

            if (subscriptionExpired) {
                writeCommands.push(["SREM", "akoko:devices", deviceId]);
                writeCommands.push(["DEL", deviceKey]);
            } else if (dirty) {
                record.sentMap = sentMap;
                writeCommands.push([
                    "SET",
                    deviceKey,
                    JSON.stringify(record),
                    "EX",
                    String(DEVICE_TTL_SECONDS)
                ]);
            }
        }));

        if (writeCommands.length > 0) {
            await redisPipeline(writeCommands);
        }

        return res.status(200).json({
            ok: true,
            checkedDevices: deviceIds.length,
            sentCount,
            skippedStale,
            removedExpired,
            failedCount
        });
    } catch (error) {
        console.error("cron error:", error);
        return res.status(500).json({ ok: false, error: "Cron execution failed" });
    }
};
