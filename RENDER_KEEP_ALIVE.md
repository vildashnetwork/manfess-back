# Render keep-alive health checks

The backend runs a Node Cron task every **10 minutes** and requests its `/health` endpoint. On Render, the task uses the platform-provided `RENDER_EXTERNAL_URL`, so no URL setting is required. If needed, set `RENDER_HEALTHCHECK_URL` to a full HTTPS URL ending in `/health` to override it.

The task is disabled outside Render unless `RENDER_HEALTHCHECK_URL` is configured. Ping failures are logged in the backend service logs.

Render free web services spin down after 15 minutes without inbound traffic. These periodic requests may keep the service warm, but they consume service usage and are not an uptime guarantee. A paid always-on Render instance is the reliable choice for production.
