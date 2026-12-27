import mongoose from "mongoose";
import { syncTombstonePlugin } from "../db/syncPlugin.js";

const expenseSchema = new mongoose.Schema({
    description: {
        type: String,
        required: true,
        trim: true,
        maxlength: 120
    },
    category: {
        type: String,
        enum: ["school_supplies", "repairs", "transport", "utilities", "food", "cleaning", "other"],
        required: true
    },
    amount: {
        type: Number,
        required: true,
        min: 1
    },
    spentAt: {
        type: Date,
        required: true,
        default: Date.now
    },
    paymentMethod: {
        type: String,
        enum: ["cash", "bank_transfer", "mobile_money", "check"],
        default: "cash"
    },
    receiptNumber: {
        type: String,
        trim: true,
        maxlength: 80,
        default: ""
    },
    notes: {
        type: String,
        trim: true,
        maxlength: 500,
        default: ""
    },
    recordedBy: {
        type: String,
        trim: true,
        default: ""
    },
    section: {
        type: String,
        enum: ["englophone"],
        default: "englophone",
        required: true
    }
}, {
    timestamps: true
});

expenseSchema.index({ section: 1, spentAt: -1 });
expenseSchema.plugin(syncTombstonePlugin);

const Expense = mongoose.model("Expense", expenseSchema);

export default Expense;
