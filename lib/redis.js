function getRedisCredentials() {
    const url =
        process.env.UPSTASH_REDIS_REST_URL ||
        process.env.KV_REST_API_URL ||
        process.env.STORAGE_KV_REST_API_URL ||
        "";
    const token =
        process.env.UPSTASH_REDIS_REST_TOKEN ||
        process.env.KV_REST_API_TOKEN ||
        process.env.STORAGE_KV_REST_API_TOKEN ||
        "";
    return {
        url: url.replace(/\/+$/, ""),
        token
    };
}

function isRedisConfigured() {
    const creds = getRedisCredentials();
    return Boolean(creds.url && creds.token);
}

async function redisCommand(args) {
    const { url, token } = getRedisCredentials();
    if (!url || !token) {
        throw new Error("Redis REST credentials are not configured.");
    }

    const res = await fetch(url, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify(args)
    });

    if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Redis HTTP ${res.status}: ${text}`);
    }

    const data = await res.json();
    if (data.error) {
        throw new Error(`Redis error: ${data.error}`);
    }
    return data.result;
}

async function redisPipeline(commands) {
    if (!Array.isArray(commands) || commands.length === 0) return [];
    const { url, token } = getRedisCredentials();
    if (!url || !token) {
        throw new Error("Redis REST credentials are not configured.");
    }

    const res = await fetch(`${url}/pipeline`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify(commands)
    });

    if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Redis pipeline HTTP ${res.status}: ${text}`);
    }

    const results = await res.json();
    if (!Array.isArray(results)) {
        throw new Error("Unexpected Redis pipeline response.");
    }
    return results.map(item => (item && !item.error ? item.result : null));
}

async function readJsonBody(req) {
    if (req.body && typeof req.body === "object") {
        return req.body;
    }
    if (typeof req.body === "string") {
        return JSON.parse(req.body);
    }
    const chunks = [];
    for await (const chunk of req) {
        chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks).toString("utf8").trim();
    return raw ? JSON.parse(raw) : {};
}

module.exports = {
    isRedisConfigured,
    redisCommand,
    redisPipeline,
    readJsonBody
};
