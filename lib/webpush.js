const webpush = require("web-push");

function getVapidConfig() {
    const publicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
    const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
    const subject = (process.env.VAPID_SUBJECT || "mailto:notifications@akoko-xi.vercel.app").trim();
    return { publicKey, privateKey, subject };
}

function getConfiguredWebPush() {
    const { publicKey, privateKey, subject } = getVapidConfig();
    if (!publicKey || !privateKey) {
        return null;
    }
    webpush.setVapidDetails(subject, publicKey, privateKey);
    return webpush;
}

module.exports = {
    getVapidConfig,
    getConfiguredWebPush
};
