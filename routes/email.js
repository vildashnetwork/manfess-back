import express from "express";
import mongoose from "mongoose";
import { sendBrandedEmail } from "../services/brevoEmail.js";
import { findStaffEmailRecipients, STAFF_EMAIL_ROLES } from "../services/staffEmailRecipients.js";
import { requireSchoolAdmin, requireSignedInUser } from "../utils/sessionAuth.js";

const apiRouter = express.Router();
const MAX_RECIPIENTS = 1000;

apiRouter.get("/auth/email/recipients", requireSignedInUser, requireSchoolAdmin, async (req, res) => {
    try {
        const { users } = await findStaffEmailRecipients({ section: req.signedInUser.section });
        return res.json({
            success: true,
            data: users.map((user) => ({
                id: String(user._id),
                name: user.name,
                username: user.username,
                role: user.role,
                email: user.email || ""
            }))
        });
    } catch (error) {
        console.error("Could not load email campaign recipients:", error);
        return res.status(500).json({ success: false, message: "Could not load email recipients." });
    }
});

apiRouter.post("/auth/email/send", requireSignedInUser, requireSchoolAdmin, async (req, res) => {
    const { subject, heading, body } = req.body || {};
    const roles = req.body?.roles;
    const userIds = req.body?.userIds;

    if (typeof subject !== "string" || !subject.trim() || subject.trim().length > 160) {
        return res.status(400).json({ success: false, message: "Enter an email subject of up to 160 characters." });
    }
    if (typeof heading !== "string" || !heading.trim() || heading.trim().length > 120) {
        return res.status(400).json({ success: false, message: "Enter an email heading of up to 120 characters." });
    }
    if (typeof body !== "string" || !body.trim() || body.trim().length > 10000) {
        return res.status(400).json({ success: false, message: "Enter an email message of up to 10,000 characters." });
    }
    if (!Array.isArray(roles) || roles.some((role) => !STAFF_EMAIL_ROLES.includes(role))) {
        return res.status(400).json({ success: false, message: "Choose valid staff roles." });
    }
    if (!Array.isArray(userIds) || userIds.length > MAX_RECIPIENTS ||
        userIds.some((id) => typeof id !== "string" || !mongoose.Types.ObjectId.isValid(id))) {
        return res.status(400).json({ success: false, message: "Choose valid individual recipients." });
    }

    const uniqueUserIds = [...new Set(userIds)];
    if (!roles.length && !uniqueUserIds.length) {
        return res.status(400).json({ success: false, message: "Choose at least one staff role or individual recipient." });
    }

    try {
        const { recipients } = await findStaffEmailRecipients({
            section: req.signedInUser.section,
            roles,
            userIds: uniqueUserIds
        });
        if (!recipients.length) {
            return res.status(400).json({ success: false, message: "The selected staff do not have valid email addresses." });
        }
        if (recipients.length > MAX_RECIPIENTS) {
            return res.status(400).json({ success: false, message: `Choose no more than ${MAX_RECIPIENTS} recipients.` });
        }
        if (!process.env.BREVO_API_KEY) {
            return res.status(503).json({ success: false, message: "Email sending is not configured. Add BREVO_API_KEY to the backend environment." });
        }

        const result = await sendBrandedEmail({
            subject: subject.trim(),
            heading: heading.trim(),
            body: body.trim(),
            preheader: heading.trim(),
            recipients
        });
        return res.json({
            success: true,
            data: { recipientCount: result.acceptedCount },
            message: `Email accepted for ${result.acceptedCount} recipient${result.acceptedCount === 1 ? "" : "s"}.`
        });
    } catch (error) {
        console.error("Could not send MANFESS email campaign:", error);
        const message = String(error?.message || "");
        const status = message.includes("not configured") ? 503 : 502;
        return res.status(status).json({
            success: false,
            message: status === 503 ? message : "Brevo could not send this email. Check the API key and verified sender, then try again."
        });
    }
});

export default apiRouter;
