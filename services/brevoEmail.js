const BREVO_EMAIL_URL = "https://api.brevo.com/v3/smtp/email";
const MAX_MESSAGE_VERSIONS = 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || "dbq5gkepx";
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

function validateCloudinaryUrl(value, resourceType) {
    let url;
    try {
        url = new URL(value);
    } catch {
        throw new Error("Gallery email media URL is invalid.");
    }
    const expectedPath = `/${CLOUDINARY_CLOUD_NAME}/${resourceType}/upload/`;
    if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com" || !url.pathname.includes(expectedPath)) {
        throw new Error("Gallery email media must use the MANFESS Cloudinary account.");
    }
    return value;
}

function galleryMediaHtml(media = []) {
    return media.map((item) => {
        const title = escapeHtml(item.title || "MANFESS Gallery");
        const caption = item.caption ? `<p style="margin:8px 0 0;color:#66736a;font-size:13px;line-height:1.6">${escapeHtml(item.caption)}</p>` : "";
        const url = escapeHtml(validateCloudinaryUrl(item.url, item.resourceType));
        if (item.resourceType === "image") {
            const imageUrl = escapeHtml(item.url.replace("/image/upload/", "/image/upload/c_limit,w_1000,q_auto,f_jpg/"));
            return `<div style="margin:24px 0;padding:12px;border:1px solid #e5ebe6;border-radius:12px"><a href="${url}" style="display:block;text-decoration:none"><img src="${imageUrl}" alt="${title}" style="display:block;width:100%;height:auto;border:0;border-radius:8px"></a><p style="margin:10px 0 0;color:#17231b;font-size:14px;font-weight:700">${title}</p>${caption}</div>`;
        }
        if (item.resourceType === "video") {
            const thumbnail = escapeHtml(validateCloudinaryUrl(item.thumbnailUrl, "video"));
            return `<div style="margin:24px 0;padding:12px;border:1px solid #e5ebe6;border-radius:12px"><a href="${url}" style="display:block;color:#0f5130;text-decoration:none"><img src="${thumbnail}" alt="Video thumbnail: ${title}" style="display:block;width:100%;height:auto;border:0;border-radius:8px"><span style="display:inline-block;margin-top:10px;padding:9px 14px;border-radius:7px;background:#0f5130;color:#ffffff;font-size:13px;font-weight:700">Watch video</span></a><p style="margin:10px 0 0;color:#17231b;font-size:14px;font-weight:700">${title}</p>${caption}</div>`;
        }
        throw new Error("Gallery email media type is invalid.");
    }).join("");
}

function buildHtml({ heading, body, preheader, media, actionUrl, actionLabel }) {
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
        ${galleryMediaHtml(media)}
        <p style="margin:24px 0 0">
          <a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:12px 18px;border-radius:9px;background:#0f5130;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700">${escapeHtml(actionLabel)}</a>
        </p>
      </td></tr>
      <tr><td style="padding:16px 24px;background:#e8f1ea;border-radius:0 0 16px 16px;color:#66736a;font-size:11px;line-height:1.6">
        MANFESS Evening School · This message was sent to your school account.
      </td></tr>
    </table>
  </body>
</html>`;
}

export async function sendBrandedEmail({
    subject,
    heading,
    body,
    preheader,
    recipients,
    media = [],
    actionUrl = PORTAL_URL,
    actionLabel = "Open MANFESS"
}) {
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

    let parsedActionUrl;
    try {
        parsedActionUrl = new URL(actionUrl);
    } catch {
        throw new Error("The email action link is invalid.");
    }
    if (parsedActionUrl.protocol !== "https:" || parsedActionUrl.hostname !== "manfess.vildashnetwork.com") {
        throw new Error("Email action links must use the MANFESS website.");
    }
    const mediaText = media.map((item) =>
        `${item.title || "Gallery media"}: ${item.url}${item.resourceType === "video" ? ` (video preview: ${item.thumbnailUrl})` : ""}`
    ).join("\n");
    const textContent = `MANFESS EVENING SCHOOL\n${heading}\n\nHello,\n\n${body}${mediaText ? `\n\n${mediaText}` : ""}\n\n${actionLabel}: ${parsedActionUrl.toString()}`;
    const payload = {
        sender: { email: SENDER_EMAIL, name: SENDER_NAME },
        subject,
        htmlContent: buildHtml({ heading, body, preheader, media, actionUrl: parsedActionUrl.toString(), actionLabel }),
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
