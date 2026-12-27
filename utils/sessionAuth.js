import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { getGalleryTokenSecret } from "./galleryToken.js";

export async function requireSignedInUser(req, res, next) {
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

export function requireSchoolAdmin(req, res, next) {
    if (!["admin", "super_admin"].includes(req.signedInUser.role)) {
        return res.status(403).json({ success: false, message: "Only school administrators can manage email settings." });
    }
    return next();
}
