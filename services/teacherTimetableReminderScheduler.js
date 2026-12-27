import cron from "node-cron";
import Timetable from "../models/Timetable.js";
import TeacherTimetableReminderRun from "../models/TeacherTimetableReminderRun.js";
import { sendBrandedEmail } from "./brevoEmail.js";

const TIME_ZONE = "Africa/Douala";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PERIOD_REMINDERS = [
    { kind: "one-hour", minutes: 60 },
    { kind: "ten-minute", minutes: 10 }
];
const localPartsFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
});

function localParts(date) {
    return Object.fromEntries(
        localPartsFormatter.formatToParts(date)
            .filter((part) => part.type !== "literal")
            .map((part) => [part.type, part.value])
    );
}

function dateKey(parts) {
    return `${parts.year}-${parts.month}-${parts.day}`;
}

function academicYearFor(date) {
    const year = Number(localParts(date).year);
    return `${year}-${year + 1}`;
}

function normalizeTime(value) {
    const match = /^(\d{1,2}):([0-5]\d)$/.exec(String(value || ""));
    return match ? `${match[1].padStart(2, "0")}:${match[2]}` : "";
}

function formatSchoolDate(date) {
    return new Intl.DateTimeFormat("en-GB", {
        timeZone: TIME_ZONE,
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
    }).format(date);
}

function periodDetails(entry) {
    const subject = entry.subjectId;
    const schoolClass = entry.classId;
    const className = [
        schoolClass?.className,
        schoolClass?.department
    ].filter(Boolean).join(" ");
    const subjectName = [
        subject?.name,
        subject?.code ? `(${subject.code})` : ""
    ].filter(Boolean).join(" ") || "Subject";
    const period = entry.periodNumber ? `Period ${entry.periodNumber}` : "Teaching period";
    const cycle = entry.cycle ? `, ${entry.cycle} cycle` : "";
    const room = entry.room ? `, Room ${entry.room}` : "";
    return `${period}: ${normalizeTime(entry.startTime)}-${normalizeTime(entry.endTime)} | ${subjectName} | ${className || "Class"}${cycle}${room}`;
}

async function scheduleForDate(date) {
    const parts = localParts(date);
    return Timetable.find({
        section: "englophone",
        academicYear: academicYearFor(date),
        day: parts.weekday,
        isActive: true
    })
        .populate({ path: "teacherId", select: "name role isActive section +email" })
        .populate({ path: "classId", select: "className department" })
        .populate({ path: "subjectId", select: "name code" })
        .sort({ startTime: 1 })
        .lean();
}

function groupByTeacher(entries) {
    const groups = new Map();
    for (const entry of entries) {
        const teacher = entry.teacherId;
        if (!teacher || teacher.role !== "teacher" || teacher.isActive === false) continue;
        const email = String(teacher.email || "").trim().toLowerCase();
        if (!EMAIL_PATTERN.test(email)) {
            console.warn(`Skipping timetable reminder for teacher ${teacher._id}: no valid email address.`);
            continue;
        }
        const id = String(teacher._id);
        const group = groups.get(id) || { teacher, email, entries: [] };
        group.entries.push(entry);
        groups.set(id, group);
    }
    return groups;
}

async function claimReminder(reminderKey) {
    try {
        await TeacherTimetableReminderRun.create({ reminderKey, status: "sending" });
        return true;
    } catch (error) {
        if (error?.code === 11000) return false;
        throw error;
    }
}

async function sendReminder({ reminderKey, teacher, email, subject, heading, body }) {
    if (!await claimReminder(reminderKey)) {
        console.info(`Teacher timetable reminder ${reminderKey} was already claimed; skipping duplicate.`);
        return;
    }

    try {
        const result = await sendBrandedEmail({
            subject,
            heading,
            preheader: heading,
            body,
            actionUrl: "https://manfess.vildashnetwork.com/app",
            actionLabel: "Open MANFESS",
            recipients: [{ email, name: teacher.name || "MANFESS teacher" }]
        });
        await TeacherTimetableReminderRun.updateOne(
            { reminderKey },
            { $set: { status: "sent", recipientCount: result.acceptedCount, sentAt: new Date(), error: "" } }
        );
        console.info(`Teacher timetable reminder sent to ${teacher._id}.`);
    } catch (error) {
        await TeacherTimetableReminderRun.updateOne(
            { reminderKey },
            { $set: { status: "failed", error: String(error?.message || "Email delivery failed").slice(0, 500) } }
        );
        console.error(`Teacher timetable reminder failed for ${teacher._id}:`, error);
    }
}

async function sendPeriodReminders(now = new Date()) {
    const minute = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
    const scheduleCache = new Map();
    for (const reminder of PERIOD_REMINDERS) {
        const target = new Date(minute.getTime() + reminder.minutes * 60_000);
        const parts = localParts(target);
        const key = dateKey(parts);
        if (!scheduleCache.has(key)) {
            scheduleCache.set(key, scheduleForDate(target));
        }
        const entries = await scheduleCache.get(key);
        const matchingEntries = entries.filter((entry) => normalizeTime(entry.startTime) === `${parts.hour}:${parts.minute}`);
        const groups = groupByTeacher(matchingEntries);
        for (const [teacherId, group] of groups) {
            const runKey = `${key}:${reminder.kind}:${teacherId}:${parts.hour}:${parts.minute}`;
            const delay = reminder.minutes === 60 ? "one hour" : "10 minutes";
            const lessonLines = group.entries.map((entry) => `- ${periodDetails(entry)}`);
            await sendReminder({
                reminderKey: runKey,
                teacher: group.teacher,
                email: group.email,
                subject: `MANFESS class reminder: starts in ${delay}`,
                heading: `Your class starts in ${delay}`,
                body: [
                    `Your teaching period${lessonLines.length === 1 ? "" : "s"} start${lessonLines.length === 1 ? "s" : ""} in ${delay}, on ${formatSchoolDate(target)}.`,
                    "",
                    ...lessonLines,
                    "",
                    "Please be ready before the scheduled start time."
                ].join("\n")
            });
        }
    }
}

async function sendMorningSchedules(now = new Date()) {
    const parts = localParts(now);
    const todayKey = dateKey(parts);
    const entries = await scheduleForDate(now);
    const groups = groupByTeacher(entries);
    for (const [teacherId, group] of groups) {
        const lines = group.entries.map((entry) => `- ${periodDetails(entry)}`);
        await sendReminder({
            reminderKey: `${todayKey}:morning:${teacherId}`,
            teacher: group.teacher,
            email: group.email,
            subject: `Today's MANFESS teaching schedule - ${formatSchoolDate(now)}`,
            heading: "Your teaching schedule for today",
            body: [
                `Here are your scheduled classes for ${formatSchoolDate(now)}.`,
                "",
                ...lines,
                "",
                "You will also receive reminders one hour and 10 minutes before each period."
            ].join("\n")
        });
    }
}

export function startTeacherTimetableReminderScheduler() {
    const periodTask = cron.schedule(
        "* * * * *",
        () => {
            void sendPeriodReminders().catch((error) => {
                console.error("Teacher period reminders failed:", error);
            });
        },
        { timezone: TIME_ZONE, noOverlap: true, name: "MANFESS teacher period reminders" }
    );
    const morningTask = cron.schedule(
        "0 7 * * *",
        () => {
            void sendMorningSchedules().catch((error) => {
                console.error("Teacher morning schedules failed:", error);
            });
        },
        { timezone: TIME_ZONE, noOverlap: true, name: "MANFESS teacher morning schedule" }
    );

    console.log("Teacher timetable emails scheduled for 07:00, 60 minutes, and 10 minutes before class (Africa/Douala).");
    return {
        stop() {
            periodTask.stop();
            morningTask.stop();
        }
    };
}
