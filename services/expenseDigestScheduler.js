import cron from "node-cron";
import Expense from "../models/Expense.js";
import ExpenseDigestRun from "../models/ExpenseDigestRun.js";
import ExpenseDigestState from "../models/ExpenseDigestState.js";
import User from "../models/User.js";
import { sendBrandedEmail } from "./brevoEmail.js";

const TIME_ZONE = "Africa/Douala";
const DIGEST_STATE_KEY = "bursar-expense-digest";
const MAX_INCLUDED_EXPENSES = 50;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const localTimeFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
});

function localParts(date) {
    return Object.fromEntries(
        localTimeFormatter.formatToParts(date)
            .filter((part) => part.type !== "literal")
            .map((part) => [part.type, part.value])
    );
}

function localDateTimeToUtc(year, month, day, hour, minute, second = 0) {
    const targetUtc = Date.UTC(year, month - 1, day, hour, minute, second);
    let candidate = new Date(targetUtc);
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const displayed = localParts(candidate);
        const displayedAsUtc = Date.UTC(
            Number(displayed.year),
            Number(displayed.month) - 1,
            Number(displayed.day),
            Number(displayed.hour),
            Number(displayed.minute),
            Number(displayed.second)
        );
        candidate = new Date(candidate.getTime() + targetUtc - displayedAsUtc);
    }
    return candidate;
}

function localDayStart(date) {
    const parts = localParts(date);
    return localDateTimeToUtc(Number(parts.year), Number(parts.month), Number(parts.day), 0, 0);
}

function digestSlotKey(date) {
    const parts = localParts(date);
    return `${parts.year}-${parts.month}-${parts.day}-${parts.hour}-${parts.minute}`;
}

function formatLocalDate(date) {
    return new Intl.DateTimeFormat("en-GB", {
        timeZone: TIME_ZONE,
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
    }).format(date);
}

function categoryLabel(value) {
    return String(value || "other").replaceAll("_", " ");
}

function expenseSummaryText(expenses, count, total) {
    const lines = [
        `New expenses since the previous update: ${count}`,
        `Total recorded: ${Number(total || 0).toLocaleString("en-US")} XAF`
    ];
    if (expenses.length) {
        lines.push("", "Recent expense entries:");
        for (const expense of expenses) {
            const details = [
                formatLocalDate(new Date(expense.spentAt || expense.createdAt)),
                `${Number(expense.amount || 0).toLocaleString("en-US")} XAF`,
                `${expense.description} (${categoryLabel(expense.category)})`
            ];
            if (expense.paymentMethod) details.push(String(expense.paymentMethod).replaceAll("_", " "));
            if (expense.recordedBy) details.push(`entered by ${expense.recordedBy}`);
            lines.push(`- ${details.join(" | ")}`);
        }
        if (count > expenses.length) {
            lines.push(`Showing ${expenses.length} of ${count} entries. Open MANFESS to see the full list.`);
        }
    } else {
        lines.push("", "No new expenses have been recorded in this interval.");
    }
    lines.push("", "Reminder: please record any outstanding school expenses in MANFESS before the next update.");
    return lines.join("\n");
}

async function createDigestRun(slotKey, windowStart, windowEnd) {
    try {
        return await ExpenseDigestRun.create({
            slotKey,
            windowStart,
            windowEnd,
            status: "sending"
        });
    } catch (error) {
        if (error?.code === 11000) return null;
        throw error;
    }
}

async function sendExpenseDigest() {
    const now = new Date();
    const slotKey = digestSlotKey(now);
    const savedState = await ExpenseDigestState.findOne({ key: DIGEST_STATE_KEY }).lean();
    const windowStart = savedState?.lastSentAt || localDayStart(now);
    const run = await createDigestRun(slotKey, windowStart, now);
    if (!run) {
        console.info(`Bursar expense digest ${slotKey} was already claimed; skipping duplicate run.`);
        return;
    }

    try {
        const bursars = await User.find({
            role: "bursar",
            section: "englophone",
            isActive: { $ne: false },
            email: { $type: "string" }
        }).select("_id name +email");
        const recipientsByEmail = new Map();
        for (const bursar of bursars) {
            const email = String(bursar.email || "").trim().toLowerCase();
            if (EMAIL_PATTERN.test(email) && !recipientsByEmail.has(email)) {
                recipientsByEmail.set(email, { email, name: bursar.name });
            }
        }
        const recipients = [...recipientsByEmail.values()];
        if (!recipients.length) {
            throw new Error("No bursar accounts with email addresses are available for the expense digest.");
        }

        const filter = {
            section: "englophone",
            createdAt: { $gte: windowStart, $lt: now }
        };
        const [totals, expenses] = await Promise.all([
            Expense.aggregate([
                { $match: filter },
                { $group: { _id: null, count: { $sum: 1 }, total: { $sum: "$amount" } } }
            ]),
            Expense.find(filter)
                .sort({ createdAt: -1 })
                .limit(MAX_INCLUDED_EXPENSES)
                .lean()
        ]);
        const count = Number(totals[0]?.count) || 0;
        const total = Number(totals[0]?.total) || 0;
        const body = expenseSummaryText(expenses, count, total);
        const result = await sendBrandedEmail({
            subject: count ? `MANFESS expense update: ${count} new entr${count === 1 ? "y" : "ies"}` : "MANFESS expense reminder",
            heading: count ? "Bursar expense update" : "Expense entry reminder",
            preheader: count
                ? `${count} new expense entries totalling ${total.toLocaleString("en-US")} XAF.`
                : "Please record any outstanding school expenses.",
            body,
            recipients
        });

        await ExpenseDigestState.findOneAndUpdate(
            { key: DIGEST_STATE_KEY },
            { $set: { lastSentAt: now }, $setOnInsert: { key: DIGEST_STATE_KEY } },
            { upsert: true, new: true, runValidators: true }
        );
        await ExpenseDigestRun.updateOne(
            { slotKey },
            { $set: { status: "sent", recipientCount: result.acceptedCount, sentAt: now, error: "" } }
        );
        console.info(`Bursar expense digest ${slotKey} accepted by Brevo for ${result.acceptedCount} recipient(s).`);
    } catch (error) {
        await ExpenseDigestRun.updateOne(
            { slotKey },
            { $set: { status: "failed", error: String(error?.message || "Email delivery failed").slice(0, 500) } }
        );
        throw error;
    }
}

export function startExpenseDigestScheduler() {
    const task = cron.schedule(
        "0 9,17 * * *",
        () => {
            void sendExpenseDigest().catch((error) => {
                console.error("Bursar expense digest failed:", error);
            });
        },
        { timezone: TIME_ZONE, noOverlap: true, name: "MANFESS bursar expense digest" }
    );
    console.log("📧 Bursar expense digests scheduled for 09:00 and 17:00 Africa/Douala.");
    return task;
}
