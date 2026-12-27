import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import GalleryPost from "../models/GalleryPost.js";
import User from "../models/User.js";
import { sendGalleryPostNotification } from "../services/emailNotifications.js";
import { getGalleryTokenSecret } from "../utils/galleryToken.js";

const router = express.Router();
const CATEGORIES = ["Campus life", "Classroom", "Events", "Achievements", "Sports", "Community"];
const CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || "dbq5gkepx";

async function requireGalleryAdmin(req, res, next) {
    const secret = getGalleryTokenSecret();
    if (!secret) {
        return res.status(503).json({
            success: false,
            message: "Gallery editing is not configured. Set JWT_SECRET on the MANFESS server."
        });
    }

    const authorization = req.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) {
        return res.status(401).json({ success: false, message: "Sign in as an administrator to manage the gallery." });
    }

    try {
        const identity = jwt.verify(token, secret, { audience: "manfess-gallery" });
        const userId = typeof identity === "object" && identity !== null ? identity.sub : null;
        if (typeof userId !== "string" || !mongoose.isValidObjectId(userId)) {
            return res.status(401).json({ success: false, message: "Your administrator session is invalid. Sign in again." });
        }

        const user = await User.findById(userId).select("name role isActive");
        if (!user || user.isActive === false) {
            return res.status(401).json({ success: false, message: "Your administrator session has expired. Sign in again." });
        }
        if (!["admin", "super_admin"].includes(user.role)) {
            return res.status(403).json({ success: false, message: "Only administrators can manage the gallery." });
        }

        req.galleryAdmin = { name: user.name };
        next();
    } catch (error) {
        if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
            return res.status(401).json({ success: false, message: "Your administrator session is invalid. Sign in again." });
        }
        console.error("Gallery administrator check failed:", error);
        return res.status(500).json({ success: false, message: "Could not verify gallery permissions." });
    }
}

function validatePost(body) {
    const { title, caption, category, url, publicId, resourceType } = body;
    if (typeof title !== "string" || !title.trim() || title.trim().length > 100) {
        return "Add a title of up to 100 characters.";
    }
    if (typeof caption !== "string" || caption.length > 600) {
        return "Keep the caption to 600 characters or fewer.";
    }
    if (!CATEGORIES.includes(category)) {
        return "Choose a valid gallery category.";
    }
    if (resourceType !== "image" && resourceType !== "video") {
        return "Choose a photo or video.";
    }
    if (typeof url !== "string" || typeof publicId !== "string" || !publicId.trim()) {
        return "Upload a photo or video before saving.";
    }
    try {
        const mediaUrl = new URL(url);
        const expectedPath = `/${CLOUDINARY_CLOUD_NAME}/${resourceType}/upload/`;
        if (mediaUrl.protocol !== "https:" || mediaUrl.hostname !== "res.cloudinary.com" || !mediaUrl.pathname.includes(expectedPath)) {
            return "Media must be uploaded to the MANFESS Cloudinary account.";
        }
    } catch {
        return "The uploaded media URL is invalid.";
    }
    return null;
}

router.get("/gallery", async (req, res) => {
    try {
        const posts = await GalleryPost.find().sort({ createdAt: -1 }).limit(500).lean();
        res.json({ success: true, data: posts });
    } catch (error) {
        console.error("Error fetching MANFESS gallery:", error);
        res.status(500).json({ success: false, message: "Could not load the MANFESS gallery." });
    }
});

router.get("/login-gallery", async (req, res) => {
    try {
        const posts = await GalleryPost.find({}, "_id title caption url resourceType createdAt")
            .sort({ createdAt: -1 })
            .limit(8)
            .lean();
        res.json({ success: true, data: posts });
    } catch (error) {
        console.error("Error fetching MANFESS login gallery:", error);
        res.status(500).json({ success: false, message: "Could not load the login gallery." });
    }
});

router.post("/gallery", requireGalleryAdmin, async (req, res) => {
    const validationError = validatePost(req.body);
    if (validationError) {
        return res.status(400).json({ success: false, message: validationError });
    }

    try {
        const post = await GalleryPost.create({
            title: req.body.title.trim(),
            caption: req.body.caption.trim(),
            category: req.body.category,
            url: req.body.url,
            publicId: req.body.publicId.trim(),
            resourceType: req.body.resourceType,
            uploadedBy: req.galleryAdmin.name
        });
        let emailNotificationWarning = "";
        try {
            const result = await sendGalleryPostNotification(post);
            console.info(`Gallery update email accepted by Brevo for ${result.acceptedCount} staff member(s).`);
        } catch (error) {
            console.error("Gallery post was saved, but staff email updates failed:", error);
            emailNotificationWarning = "The gallery post was saved, but staff update emails could not be sent. Check staff email addresses, BREVO_API_KEY, and the verified sender.";
        }
        res.status(201).json({
            success: true,
            data: { ...post.toObject(), ...(emailNotificationWarning ? { emailNotificationWarning } : {}) },
            message: emailNotificationWarning || "Gallery post added."
        });
    } catch (error) {
        console.error("Error adding MANFESS gallery post:", error);
        res.status(500).json({ success: false, message: "Could not save the gallery post." });
    }
});

router.put("/gallery/:id", requireGalleryAdmin, async (req, res) => {
    const { title, caption, category } = req.body;
    if (typeof title !== "string" || !title.trim() || title.trim().length > 100 ||
        typeof caption !== "string" || caption.length > 600 || !CATEGORIES.includes(category)) {
        return res.status(400).json({ success: false, message: "Check the title, caption, and category." });
    }
    const mediaWasChanged = ["url", "publicId", "resourceType"].some((field) => field in req.body);
    if (mediaWasChanged) {
        const validationError = validatePost(req.body);
        if (validationError) {
            return res.status(400).json({ success: false, message: validationError });
        }
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({ success: false, message: "Gallery post not found." });
    }

    try {
        const updates = { title: title.trim(), caption: caption.trim(), category };
        if (mediaWasChanged) {
            updates.url = req.body.url;
            updates.publicId = req.body.publicId.trim();
            updates.resourceType = req.body.resourceType;
        }
        const post = await GalleryPost.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
        if (!post) {
            return res.status(404).json({ success: false, message: "Gallery post not found." });
        }
        res.json({ success: true, data: post, message: "Gallery post updated." });
    } catch (error) {
        console.error("Error updating MANFESS gallery post:", error);
        res.status(500).json({ success: false, message: "Could not update the gallery post." });
    }
});

router.delete("/gallery/:id", requireGalleryAdmin, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({ success: false, message: "Gallery post not found." });
    }

    try {
        const post = await GalleryPost.findByIdAndDelete(req.params.id);
        if (!post) {
            return res.status(404).json({ success: false, message: "Gallery post not found." });
        }
        res.json({ success: true, message: "Gallery post removed." });
    } catch (error) {
        console.error("Error removing MANFESS gallery post:", error);
        res.status(500).json({ success: false, message: "Could not remove the gallery post." });
    }
});

export default router;
