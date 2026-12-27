import mongoose from "mongoose";

const teacherTimetableReminderRunSchema = new mongoose.Schema({
    reminderKey: {
        type: String,
        required: true,
        unique: true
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

export default mongoose.model("TeacherTimetableReminderRun", teacherTimetableReminderRunSchema);
