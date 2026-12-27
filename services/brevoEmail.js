const BREVO_EMAIL_URL = "https://api.brevo.com/v3/smtp/email";
const MAX_MESSAGE_VERSIONS = 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL || "manfessschool@gmail.com";
const SENDER_NAME = process.env.BREVO_SENDER_NAME || "MANFESS Evening School";
const PORTAL_URL = "https://manfess.vildashnetwork.com/app";

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function bodyToHtml(body) {
    return String(body)
        .trim()
        .split(/\n{2,}/)
        .filter(Boolean)
        .map((paragraph) => `<p style="margin:0 0 16px;line-height:1.7;color:#374151;white-space:pre-line">${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`)
        .join("");
}

function buildHtml({ heading, body, preheader }) {
    return `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
  <body style="margin:0;padding:24px 12px;background:#f1f5f2;font-family:Arial,Helvetica,sans-serif;color:#17231b">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader || heading)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;margin:0 auto;border-collapse:collapse">
      <tr><td style="padding:18px 24px;background:#0f5130;border-radius:16px 16px 0 0">
        <div style="font-size:12px;font-weight:700;letter-spacing:2px;color:#c9e7d2">MANFESS</div>
        <div style="margin-top:4px;font-size:11px;color:#e7f3ea">EVENING SCHOOL</div>
      </td></tr>
      <tr><td style="padding:30px 28px;background:#ffffff">
        <p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#15803d">School update</p>
        <h1 style="margin:0 0 20px;font-size:26px;line-height:1.25;color:#17231b">${escapeHtml(heading)}</h1>
        <p style="margin:0 0 16px;color:#374151">Hello,</p>
        ${bodyToHtml(body)}
        <p style="margin:24px 0 0">
          <a href="${PORTAL_URL}" style="display:inline-block;padding:12px 18px;border-radius:9px;background:#0f5130;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700">Open MANFESS</a>
        </p>
      </td></tr>
      <tr><td style="padding:16px 24px;background:#e8f1ea;border-radius:0 0 16px 16px;color:#66736a;font-size:11px;line-height:1.6">
        MANFESS Evening School · This message was sent to your school account.
      </td></tr>
    </table>
  </body>
</html>`;
}

export async function sendBrandedEmail({ subject, heading, body, preheader, recipients }) {
    const apiKey = process.env.BREVO_API_KEY;
    if (!apiKey) {
        throw new Error("Brevo is not configured. Add BREVO_API_KEY to the backend environment.");
    }
    if (!Array.isArray(recipients) || recipients.length === 0 || recipients.length > MAX_MESSAGE_VERSIONS) {
        throw new Error(`Brevo email batches must contain between 1 and ${MAX_MESSAGE_VERSIONS} recipients.`);
    }

    const invalidRecipient = recipients.find((recipient) =>
        typeof recipient.email !== "string" || !EMAIL_PATTERN.test(recipient.email)
    );
    if (invalidRecipient) {
        throw new Error("A recipient does not have a valid email address.");
    }

    const textContent = `MANFESS EVENING SCHOOL\n${heading}\n\nHello,\n\n${body}\n\nOpen MANFESS: ${PORTAL_URL}`;
    const payload = {
        sender: { email: SENDER_EMAIL, name: SENDER_NAME },
        subject,
        htmlContent: buildHtml({ heading, body, preheader }),
        textContent,
        messageVersions: recipients.map((recipient) => ({
            to: [{ email: recipient.email, name: recipient.name || "MANFESS user" }]
        }))
    };

    let response;
    try {
        response = await fetch(BREVO_EMAIL_URL, {
            method: "POST",
            headers: {
                accept: "application/json",
                "api-key": apiKey,
                "content-type": "application/json"
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(20000)
        });
    } catch (error) {
        if (error?.name === "TimeoutError" || error?.name === "AbortError") {
            throw new Error("Brevo did not respond in time. Please try again.");
        }
        throw new Error("Could not connect to Brevo. Check the backend network and try again.");
    }

    const responseText = await response.text();
    let result;
    try {
        result = responseText ? JSON.parse(responseText) : {};
    } catch {
        throw new Error(`Brevo returned an invalid response (HTTP ${response.status}).`);
    }
    if (!response.ok) {
        console.error("Brevo rejected an email batch with HTTP", response.status);
        throw new Error(`Brevo could not accept the email batch (HTTP ${response.status}). Check the API key and sender verification.`);
    }

    const messageIds = Array.isArray(result.messageIds) ? result.messageIds : [];
    if (messageIds.length !== recipients.length) {
        throw new Error(`Brevo accepted ${messageIds.length} of ${recipients.length} email messages.`);
    }
    return { acceptedCount: messageIds.length };
}
