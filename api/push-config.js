const { isRedisConfigured } = require("../lib/redis");
const { getVapidConfig } = require("../lib/webpush");

module.exports = async function handler(req, res) {
    if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return res.status(405).json({ error: "Method not allowed" });
    }

    const vapid = getVapidConfig();
    const hasVapid = Boolean(vapid.publicKey && vapid.privateKey);
    const hasRedis = isRedisConfigured();

    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
        configured: hasVapid && hasRedis,
        hasVapid,
        hasRedis,
        publicKey: hasVapid ? vapid.publicKey : ""
    });
};
