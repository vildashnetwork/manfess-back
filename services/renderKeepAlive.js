import cron from "node-cron";

const PING_INTERVAL = "*/10 * * * *";
const REQUEST_TIMEOUT_MS = 10_000;

function healthCheckUrl() {
    const explicitHealthUrl = process.env.RENDER_HEALTHCHECK_URL;
    if (explicitHealthUrl) {
        const url = new URL(explicitHealthUrl);
        if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
            throw new Error("RENDER_HEALTHCHECK_URL must use HTTPS.");
        }
        return url.toString();
    }

    const serviceUrl = process.env.RENDER_EXTERNAL_URL;
    if (!serviceUrl) return null;

    const url = new URL(serviceUrl);
    if (url.protocol !== "https:") {
        throw new Error("RENDER_EXTERNAL_URL must use HTTPS.");
    }
    url.pathname = `${url.pathname.replace(/\/+$/, "")}/health`;
    url.search = "";
    url.hash = "";
    return url.toString();
}

async function pingHealthEndpoint(url) {
    const response = await fetch(url, {
        method: "GET",
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    if (!response.ok) {
        throw new Error(`Health endpoint returned HTTP ${response.status}.`);
    }
    console.info(`Render keep-alive health check succeeded (HTTP ${response.status}).`);
}

export function startRenderKeepAlive() {
    const url = healthCheckUrl();
    if (!url) {
        console.info("Render keep-alive disabled: RENDER_EXTERNAL_URL is not set.");
        return { stop() {} };
    }

    const task = cron.schedule(
        PING_INTERVAL,
        () => {
            return pingHealthEndpoint(url).catch((error) => {
                console.error("Render keep-alive health check failed:", error);
            });
        },
        { noOverlap: true, name: "MANFESS Render keep-alive" }
    );
    console.info("Render keep-alive health checks scheduled every 10 minutes.");
    return task;
}
