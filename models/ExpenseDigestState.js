import mongoose from "mongoose";

const expenseDigestStateSchema = new mongoose.Schema({
    key: {
        type: String,
        required: true,
        unique: true
    },
    lastSentAt: {
        type: Date,
        required: true
    }
}, { timestamps: true });

export default mongoose.model("ExpenseDigestState", expenseDigestStateSchema);
