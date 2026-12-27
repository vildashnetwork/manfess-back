import mongoose from "mongoose";

const appAccessSettingsSchema = new mongoose.Schema({
  _id: {
    type: String,
    default: "school",
  },
  cycleStartedAt: {
    type: Date,
    required: true,
  },
  paymentConfirmedAt: {
    type: Date,
    default: null,
  },
  paymentConfirmedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  manuallyBlocked: {
    type: Boolean,
    default: false,
  },
  manuallyBlockedAt: {
    type: Date,
    default: null,
  },
  manuallyBlockedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
}, {
  timestamps: true,
  versionKey: false,
});

export default mongoose.model("AppAccessSettings", appAccessSettingsSchema);
