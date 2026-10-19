import mongoose from "mongoose"
import { syncTombstonePlugin } from "../db/syncPlugin.js";

const ClassTeacherAssignmentSchema = new mongoose.Schema({
    classId: {
        type: String,
        required: true
    },
    teacherIds: {
        type: [String],
        default: []
    }
}, { _id: false });

const SubjectSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true
    },
    code: {
        type: String,
        required: true
    },
    coefficient: {
        type: Number,
        required: true
    },
    cycle: {
        type: String,
        required: true
    },
    section: {
        type: String,
        enum: ["englophone"],
        default: "englophone",
        required: true,
        trim: true
    },
    classIds: {
        type: [String],
        default: []
    },
    teacherIds: {
        type: [String],
        default: []
    },
    classTeacherAssignments: {
        type: [ClassTeacherAssignmentSchema],
        default: undefined
    },
    periodsPerWeek: {
        type: Number,
        min: [1, "Periods per week must be at least 1"],
        max: [20, "Periods per week cannot exceed 20"],
        default: 4
    },
    periodsByClass: {
        type: Map,
        of: Number,
        default: {}
    }
}, { timestamps: true })

// Record deletions for the offline/online sync
SubjectSchema.plugin(syncTombstonePlugin);

SubjectSchema.index({ section: 1 });

const Subject = mongoose.model("Subject", SubjectSchema)

export default Subject