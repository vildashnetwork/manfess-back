import express from "express";
import mongoose from "mongoose";
import User from "../models/User.js";
import { sendBrandedEmail } from "../services/brevoEmail.js";
import { requireSchoolAdmin, requireSignedInUser } from "../utils/sessionAuth.js";

const apiRouter = express.Router();
const STAFF_ROLES = ["admin", "super_admin", "teacher", "bursar"];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_RECIPIENTS = 1000;

apiRouter.get("/auth/email/recipients", requireSignedInUser, requireSchoolAdmin, async (req, res) => {
    try {
        const users = await User.find({
            section: req.signedInUser.section,
            role: { $in: STAFF_ROLES },
            isActive: { $ne: false }
        })
            .select("_id name username role +email")
            .sort({ name: 1 });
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
    if (!Array.isArray(roles) || roles.some((role) => !STAFF_ROLES.includes(role))) {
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

    const recipientFilters = [];
    if (roles.length) recipientFilters.push({ role: { $in: [...new Set(roles)] } });
    if (uniqueUserIds.length) recipientFilters.push({ _id: { $in: uniqueUserIds } });

    try {
        const users = await User.find({
            section: req.signedInUser.section,
            role: { $in: STAFF_ROLES },
            isActive: { $ne: false },
            $or: recipientFilters
        }).select("_id name +email");
        const recipientsByEmail = new Map();
        for (const user of users) {
            const email = String(user.email || "").trim().toLowerCase();
            if (email && EMAIL_PATTERN.test(email) && !recipientsByEmail.has(email)) {
                recipientsByEmail.set(email, { email, name: user.name });
            }
        }
        const recipients = [...recipientsByEmail.values()];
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
