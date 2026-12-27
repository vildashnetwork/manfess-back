import { createHash, randomBytes } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/User.js";
import GoogleLinkState from "../models/GoogleLinkState.js";
import { normalizeSchoolSection } from "../utils/schoolSection.js";
import { getGalleryTokenSecret } from "../utils/galleryToken.js";

const apiRouter = express.Router();
const callbackRouter = express.Router();
const STAFF_ROLES = new Set(["admin", "super_admin", "teacher", "bursar"]);
const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USER_INFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const APP_CALLBACK_URL = "manfess://google-email-linked";
const DEFAULT_GOOGLE_REDIRECT_URI = "https://auth.manfess.vildashnetwork.com/auth/callback";
const STATE_LIFETIME_MS = 10 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const hashState = (state) => createHash("sha256").update(state).digest("hex");
const googleRedirectUri = () => process.env.GOOGLE_REDIRECT_URI || DEFAULT_GOOGLE_REDIRECT_URI;

function normalizeAppReturnUrl(value) {
    if (value === APP_CALLBACK_URL) return APP_CALLBACK_URL;
    if (typeof value !== "string") return null;

    try {
        const callback = new URL(value);
        const isExpoScheme = callback.protocol === "exp:" || callback.protocol === "exps:";
        const isExpoPath = callback.pathname === "/--/google-email-linked"
            || callback.pathname === "/google-email-linked";
        if (!isExpoScheme || !callback.hostname || callback.username || callback.password || !isExpoPath) {
            return null;
        }
        callback.search = "";
        callback.hash = "";
        return callback.toString();
    } catch {
        return null;
    }
}

function finishMobileFlow(res, status, reason, returnUrl = APP_CALLBACK_URL) {
    const callback = new URL(returnUrl);
    callback.searchParams.set("status", status);
    if (reason) callback.searchParams.set("reason", reason);
    return res.redirect(302, callback.toString());
}

async function requireSignedInUser(req, res, next) {
    const secret = getGalleryTokenSecret();
    if (!secret) {
        return res.status(503).json({
            success: false,
            message: "MANFESS account verification is not configured on the server."
        });
    }

    const authorization = req.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) {
        return res.status(401).json({ success: false, message: "Sign in to MANFESS and try again." });
    }

    let identity;
    try {
        identity = jwt.verify(token, secret, {
            audience: ["manfess-app", "manfess-gallery"]
        });
    } catch {
        return res.status(401).json({ success: false, message: "Your MANFESS session has expired. Sign in again." });
    }

    const userId = typeof identity === "object" && identity !== null ? identity.sub : null;
    if (typeof userId !== "string") {
        return res.status(401).json({ success: false, message: "Your MANFESS session is invalid. Sign in again." });
    }

    try {
        const user = await User.findById(userId).select("+email");
        if (!user || user.isActive === false) {
            return res.status(401).json({ success: false, message: "This MANFESS account is no longer active." });
        }
        req.signedInUser = user;
        return next();
    } catch (error) {
        console.error("Could not verify MANFESS account session:", error);
        return res.status(500).json({ success: false, message: "Could not check your MANFESS account." });
    }
}

function requireSchoolAdmin(req, res, next) {
    if (!["admin", "super_admin"].includes(req.signedInUser.role)) {
        return res.status(403).json({ success: false, message: "Only school administrators can manage staff emails." });
    }
    return next();
}

function publicUser(user) {
    return {
        id: String(user._id),
        name: user.name,
        username: user.username,
        phone: user.phone,
        role: user.role,
        email: user.email || "",
        qualification: user.qualification,
        subjectIds: user.subjectIds,
        classIds: user.classIds,
        acedemicYear: user.acedemicYear
    };
}

apiRouter.get("/auth/me", requireSignedInUser, (req, res) => {
    res.json({ success: true, data: publicUser(req.signedInUser) });
});

apiRouter.get("/auth/staff-emails", requireSignedInUser, requireSchoolAdmin, async (req, res) => {
    try {
        const section = normalizeSchoolSection(req.query.section || "englophone", "englophone");
        const users = await User.find({
            section,
            role: { $in: [...STAFF_ROLES] }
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
        console.error("Could not load staff email settings:", error);
        return res.status(500).json({ success: false, message: "Could not load staff email settings." });
    }
});

apiRouter.patch("/auth/users/:id/email", requireSignedInUser, requireSchoolAdmin, async (req, res) => {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({ success: false, message: "Invalid user ID." });
    }
    if (typeof req.body?.email !== "string") {
        return res.status(400).json({ success: false, message: "Provide an email address or an empty value to clear it." });
    }

    const email = req.body.email.trim().toLowerCase();
    if (email && (email.length > 254 || !EMAIL_PATTERN.test(email))) {
        return res.status(400).json({ success: false, message: "Enter a valid email address." });
    }

    try {
        const user = await User.findById(req.params.id).select("+email +googleSub");
        if (!user || !STAFF_ROLES.has(user.role)) {
            return res.status(404).json({ success: false, message: "Staff account not found." });
        }

        if (email && email !== user.email) {
            const existingUser = await User.findOne({
                _id: { $ne: user._id },
                email
            }).select("_id");
            if (existingUser) {
                return res.status(409).json({ success: false, message: "That email address is already assigned to another account." });
            }

            user.email = email;
            user.googleSub = undefined;
        } else if (!email && (user.email || user.googleSub)) {
            user.email = undefined;
            user.googleSub = undefined;
        }

        await user.save();
        return res.json({
            success: true,
            data: {
                id: String(user._id),
                email: user.email || "",
                googleLinked: Boolean(user.googleSub)
            },
            message: "Staff email updated."
        });
    } catch (error) {
        if (error?.name === "MongoServerError" && error.code === 11000) {
            return res.status(409).json({ success: false, message: "That email address is already assigned to another account." });
        }
        console.error("Could not update staff email:", error);
        return res.status(500).json({ success: false, message: "Could not update staff email." });
    }
});

apiRouter.post("/auth/google/link/start", requireSignedInUser, async (req, res) => {
    const user = req.signedInUser;
    const requestedReturnUrl = req.body?.returnUrl;
    const returnUrl = requestedReturnUrl === undefined
        ? APP_CALLBACK_URL
        : normalizeAppReturnUrl(requestedReturnUrl);
    if (!returnUrl) {
        return res.status(400).json({ success: false, message: "The mobile app callback URL is invalid." });
    }
    if (!STAFF_ROLES.has(user.role)) {
        return res.status(403).json({ success: false, message: "Google email linking is for MANFESS staff accounts." });
    }
    if (user.email) {
        return res.status(409).json({ success: false, message: "A Google email is already linked to this MANFESS account." });
    }
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
        return res.status(503).json({
            success: false,
            message: "Google account linking is not configured on the MANFESS server. Ask the administrator to add the Google OAuth client ID and secret."
        });
    }

    try {
        const state = randomBytes(32).toString("base64url");
        const expiresAt = new Date(Date.now() + STATE_LIFETIME_MS);
        await GoogleLinkState.create({
            stateHash: hashState(state),
            userId: user._id,
            returnUrl,
            expiresAt
        });

        const authorizationUrl = new URL(GOOGLE_AUTHORIZE_URL);
        authorizationUrl.search = new URLSearchParams({
            client_id: process.env.GOOGLE_CLIENT_ID,
            redirect_uri: googleRedirectUri(),
            response_type: "code",
            scope: "openid email profile",
            state,
            prompt: "select_account",
            access_type: "online"
        }).toString();

        res.json({
            success: true,
            data: {
                authorizationUrl: authorizationUrl.toString(),
                username: user.username,
                expiresAt: expiresAt.toISOString()
            }
        });
    } catch (error) {
        console.error("Could not start Google email linking:", error);
        res.status(500).json({ success: false, message: "Could not start Google account linking. Please try again." });
    }
});

callbackRouter.get("/callback", async (req, res) => {
    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!state) return finishMobileFlow(res, "error", "missing_state");

    let linkState;
    try {
        linkState = await GoogleLinkState.findOneAndDelete({ stateHash: hashState(state) });
    } catch (error) {
        console.error("Could not validate Google account linking state:", error);
        return finishMobileFlow(res, "error", "server_error");
    }
    if (!linkState) return finishMobileFlow(res, "error", "invalid_or_expired_state");
    const returnUrl = normalizeAppReturnUrl(linkState.returnUrl) || APP_CALLBACK_URL;
    const finish = (status, reason) => finishMobileFlow(res, status, reason, returnUrl);
    if (linkState.expiresAt <= new Date()) return finish("error", "invalid_or_expired_state");

    if (typeof req.query.error === "string") {
        return finish("cancelled", "google_sign_in_cancelled");
    }

    const code = typeof req.query.code === "string" ? req.query.code : "";
    if (!code) return finish("error", "missing_authorization_code");

    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
        return finish("error", "server_not_configured");
    }

    try {
        const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                code,
                client_id: process.env.GOOGLE_CLIENT_ID,
                client_secret: process.env.GOOGLE_CLIENT_SECRET,
                redirect_uri: googleRedirectUri(),
                grant_type: "authorization_code"
            }),
            signal: AbortSignal.timeout(12000)
        });
        if (!tokenResponse.ok) {
            console.error("Google OAuth code exchange failed with HTTP", tokenResponse.status);
            return finish("error", "google_code_exchange_failed");
        }

        const tokenData = await tokenResponse.json();
        if (typeof tokenData.access_token !== "string") {
            return finish("error", "google_access_token_missing");
        }

        const profileResponse = await fetch(GOOGLE_USER_INFO_URL, {
            headers: { Authorization: `Bearer ${tokenData.access_token}` },
            signal: AbortSignal.timeout(12000)
        });
        if (!profileResponse.ok) {
            console.error("Google account profile request failed with HTTP", profileResponse.status);
            return finish("error", "google_profile_failed");
        }

        const profile = await profileResponse.json();
        const email = typeof profile.email === "string" ? profile.email.trim().toLowerCase() : "";
        if (profile.email_verified !== true || !email || typeof profile.sub !== "string") {
            return finish("error", "google_email_not_verified");
        }

        const user = await User.findById(linkState.userId).select("+email +googleSub");
        if (!user || user.isActive === false || !STAFF_ROLES.has(user.role)) {
            return finish("error", "manfess_account_unavailable");
        }
        if (user.email && user.email.toLowerCase() !== email) {
            return finish("error", "manfess_account_already_has_email");
        }

        const otherUser = await User.findOne({
            _id: { $ne: user._id },
            $or: [{ email }, { googleSub: profile.sub }]
        }).select("_id");
        if (otherUser) {
            return finish("error", "google_email_already_linked");
        }

        user.email = email;
        user.googleSub = profile.sub;
        await user.save();
        return finish("success");
    } catch (error) {
        if (error?.name === "MongoServerError" && error.code === 11000) {
            return finish("error", "google_email_already_linked");
        }
        console.error("Google email linking failed:", error);
        return finish("error", "google_link_failed");
    }
});

export { callbackRouter as googleAuthCallbackRouter };
export default apiRouter;
