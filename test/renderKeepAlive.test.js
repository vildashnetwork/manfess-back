import test from "node:test";
import assert from "node:assert/strict";
import cron from "node-cron";
import { startRenderKeepAlive } from "../services/renderKeepAlive.js";

test("schedules a Render health check every ten minutes", async () => {
    const originalSchedule = cron.schedule;
    const originalExternalUrl = process.env.RENDER_EXTERNAL_URL;
    const originalHealthUrl = process.env.RENDER_HEALTHCHECK_URL;
    const originalFetch = globalThis.fetch;
    let scheduledExpression;
    let callback;
    let requestedUrl;

    process.env.RENDER_EXTERNAL_URL = "https://manfess-back.onrender.com/";
    delete process.env.RENDER_HEALTHCHECK_URL;
    cron.schedule = (expression, scheduledCallback) => {
        scheduledExpression = expression;
        callback = scheduledCallback;
        return { stop() {} };
    };
    globalThis.fetch = async (url, options) => {
        requestedUrl = url;
        assert.equal(options.method, "GET");
        return { ok: true, status: 200 };
    };

    try {
        const task = startRenderKeepAlive();
        assert.equal(scheduledExpression, "*/10 * * * *");
        callback();
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(requestedUrl, "https://manfess-back.onrender.com/health");
        task.stop();
    } finally {
        cron.schedule = originalSchedule;
        globalThis.fetch = originalFetch;
        if (originalExternalUrl === undefined) delete process.env.RENDER_EXTERNAL_URL;
        else process.env.RENDER_EXTERNAL_URL = originalExternalUrl;
        if (originalHealthUrl === undefined) delete process.env.RENDER_HEALTHCHECK_URL;
        else process.env.RENDER_HEALTHCHECK_URL = originalHealthUrl;
    }
});

test("does not schedule pings when outside Render and no URL is configured", () => {
    const originalExternalUrl = process.env.RENDER_EXTERNAL_URL;
    const originalHealthUrl = process.env.RENDER_HEALTHCHECK_URL;
    const originalSchedule = cron.schedule;
    let scheduled = false;

    delete process.env.RENDER_EXTERNAL_URL;
    delete process.env.RENDER_HEALTHCHECK_URL;
    cron.schedule = () => {
        scheduled = true;
        return { stop() {} };
    };

    try {
        startRenderKeepAlive();
        assert.equal(scheduled, false);
    } finally {
        cron.schedule = originalSchedule;
        if (originalExternalUrl === undefined) delete process.env.RENDER_EXTERNAL_URL;
        else process.env.RENDER_EXTERNAL_URL = originalExternalUrl;
        if (originalHealthUrl === undefined) delete process.env.RENDER_HEALTHCHECK_URL;
        else process.env.RENDER_HEALTHCHECK_URL = originalHealthUrl;
    }
});
