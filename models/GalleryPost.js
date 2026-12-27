import mongoose from "mongoose";
import { syncTombstonePlugin } from "../db/syncPlugin.js";

const galleryPostSchema = new mongoose.Schema({
    title: {
        type: String,
        required: true,
        trim: true,
        maxlength: 100
    },
    caption: {
        type: String,
        trim: true,
        maxlength: 600,
        default: ""
    },
    category: {
        type: String,
        enum: ["Campus life", "Classroom", "Events", "Achievements", "Sports", "Community"],
        default: "Campus life"
    },
    url: {
        type: String,
        required: true,
        match: /^https:\/\/res\.cloudinary\.com\//
    },
    publicId: {
        type: String,
        required: true,
        trim: true,
        maxlength: 255
    },
    resourceType: {
        type: String,
        enum: ["image", "video"],
        required: true
    },
    uploadedBy: {
        type: String,
        trim: true,
        maxlength: 100,
        default: ""
    }
}, { timestamps: true });

galleryPostSchema.index({ createdAt: -1 });
galleryPostSchema.plugin(syncTombstonePlugin);

export default mongoose.model("GalleryPost", galleryPostSchema);
