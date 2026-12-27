import mongoose from "mongoose"
import { syncTombstonePlugin } from "../db/syncPlugin.js";

const userschema = new mongoose.Schema({
    name: {
        type: String,
        required: true
    },
    username: {
        type: String,
        required: true,
        unique: true
    },
    phone: {
        type: String,
        required: true,
        unique: true
    },
    email: {
        type: String,
        trim: true,
        lowercase: true,
        select: false,
        match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address"]
    },
    googleSub: {
        type: String,
        trim: true,
        select: false
    },
    role: {
        type: String,
        enum: ["teacher", "admin", "super_admin", "bursar"]
    },
    isActive: {
        type: Boolean,
        default: true
    },
    qualification: {
        type: String,
        default: ""
    },
    subjectIds: {
        type: [String],
        default: []
    },
    classIds: {
        type: [String],
        default: []
    },
    section: {
        type: String,
        enum: ["englophone"],
        default: "englophone",
        required: true,
        trim: true
    },
    isPermanent: {
        type: Boolean,
        default: false
    },
    monthlySalary: {
        type: Number,
        min: [0, "Monthly salary cannot be negative"],
        default: 0
    },
    availableDays: {
        type: [String],
        default: []
    },
    acedemicYear: {
        type: String,
        required: true
    }

}, { timestamps: true });

// Record deletions for the offline/online sync
userschema.plugin(syncTombstonePlugin);

userschema.index({ section: 1 });
userschema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: "string" } } });
userschema.index({ googleSub: 1 }, { unique: true, partialFilterExpression: { googleSub: { $type: "string" } } });

const User = mongoose.model("User", userschema);

export default User;