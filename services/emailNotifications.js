import { sendBrandedEmail } from "./brevoEmail.js";
import { findStaffEmailRecipients, STAFF_EMAIL_ROLES } from "./staffEmailRecipients.js";

const TIME_ZONE = "Africa/Douala";

function videoThumbnailUrl(url) {
    if (!url.includes("/video/upload/")) {
        throw new Error("The gallery video URL is invalid.");
    }
    return url
        .replace("/video/upload/", "/video/upload/so_0,w_1000,f_jpg/")
        .replace(/\.[^/.?]+(?=\?|$)/, ".jpg");
}

function formatLocalDate(value) {
    return new Intl.DateTimeFormat("en-GB", {
        timeZone: TIME_ZONE,
        dateStyle: "medium",
        timeStyle: "short"
    }).format(value instanceof Date ? value : new Date(value));
}

async function recipientsFor(section, roles) {
    const { recipients } = await findStaffEmailRecipients({ section, roles });
    if (!recipients.length) {
        throw new Error("No active staff recipients with valid email addresses were found.");
    }
    return recipients;
}

export async function sendGalleryPostNotification(post) {
    const recipients = await recipientsFor("englophone", STAFF_EMAIL_ROLES);
    const media = {
        resourceType: post.resourceType,
        url: post.url,
        title: post.title,
        caption: post.caption || ""
    };
    if (post.resourceType === "video") {
        media.thumbnailUrl = videoThumbnailUrl(post.url);
    }

    return sendBrandedEmail({
        subject: `New MANFESS Gallery post: ${post.title}`,
        heading: post.title,
        preheader: `A new ${post.resourceType} was shared in the MANFESS Gallery.`,
        body: `A new ${post.resourceType} has been added to the MANFESS Gallery.\n\nCategory: ${post.category}\nShared by: ${post.uploadedBy || "MANFESS staff"}${post.caption ? `\n\n${post.caption}` : ""}`,
        media: [media],
        actionUrl: "https://manfess.vildashnetwork.com/app/gallery",
        actionLabel: "View MANFESS Gallery",
        recipients
    });
}

export async function sendFeePaymentNotification({ student, payment, className, remainingBalance }) {
    const recipients = await recipientsFor(student.section, ["admin", "super_admin", "bursar"]);
    const paymentDate = payment.paidAt instanceof Date ? payment.paidAt : new Date(payment.paidAt);
    const feeLabel = payment.feeType === "registration" ? "Registration fee" : "Tuition fee";
    const installmentLine = payment.installmentNumber
        ? `Installment: ${payment.installmentNumber}\n`
        : "";
    const body = [
        `A fee payment has been recorded for ${student.fullName}.`,
        "",
        `Student: ${student.fullName}`,
        `Admission number: ${student.matricule || "Not available"}`,
        `Class: ${className || "Not available"}`,
        `Payment type: ${feeLabel}`,
        `Amount received: ${Number(payment.amount).toLocaleString("en-US")} XAF`,
        installmentLine.trim(),
        `Remaining fees: ${Number(remainingBalance).toLocaleString("en-US")} XAF`,
        `Recorded by: ${payment.recordedBy || "MANFESS staff"}`,
        `Date: ${formatLocalDate(paymentDate)}`
    ].filter(Boolean).join("\n");

    return sendBrandedEmail({
        subject: `Fee payment recorded: ${student.fullName}`,
        heading: "Fee payment received",
        preheader: `${Number(payment.amount).toLocaleString("en-US")} XAF recorded for ${student.fullName}.`,
        body,
        actionUrl: "https://manfess.vildashnetwork.com/app/fees",
        actionLabel: "Open Fees & Finance",
        recipients
    });
}
