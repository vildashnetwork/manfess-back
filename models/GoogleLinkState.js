import mongoose from "mongoose";

const googleLinkStateSchema = new mongoose.Schema({
    stateHash: {
        type: String,
        required: true,
        unique: true
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    returnUrl: {
        type: String,
        trim: true
    },
    expiresAt: {
        type: Date,
        required: true
    }
}, { timestamps: true });

googleLinkStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("GoogleLinkState", googleLinkStateSchema);
