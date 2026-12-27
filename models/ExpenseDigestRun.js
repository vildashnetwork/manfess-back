import mongoose from "mongoose";

const expenseDigestRunSchema = new mongoose.Schema({
    slotKey: {
        type: String,
        required: true,
        unique: true
    },
    windowStart: {
        type: Date,
        required: true
    },
    windowEnd: {
        type: Date,
        required: true
    },
    status: {
        type: String,
        enum: ["sending", "sent", "failed"],
        default: "sending",
        required: true
    },
    recipientCount: {
        type: Number,
        default: 0,
        min: 0
    },
    error: {
        type: String,
        trim: true,
        maxlength: 500,
        default: ""
    },
    sentAt: {
        type: Date
    }
}, { timestamps: true });

export default mongoose.model("ExpenseDigestRun", expenseDigestRunSchema);
