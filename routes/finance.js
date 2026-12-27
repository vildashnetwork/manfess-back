import express from "express";
import mongoose from "mongoose";
import Expense from "../models/Expense.js";
import Student from "../models/Students.js";
import TeacherSalary from "../models/TeacherSalary.js";
import { buildInclusiveSectionFilter } from "../utils/schoolSection.js";

const router = express.Router();
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const EXPENSE_CATEGORIES = ["school_supplies", "repairs", "transport", "utilities", "food", "cleaning", "other"];
const PAYMENT_METHODS = ["cash", "bank_transfer", "mobile_money", "check"];

const parsePeriod = (monthValue, yearValue) => {
    const month = Number.parseInt(monthValue, 10);
    const year = Number.parseInt(yearValue, 10);
    if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 1900 || year > 9999) {
        return null;
    }
    const start = new Date(Date.UTC(year, month - 1, 1));
    return {
        start,
        end: new Date(Date.UTC(year, month, 1)),
        trendStart: new Date(Date.UTC(year, month - 6, 1)),
        month,
        year
    };
};

const firstResult = (facet, key) => facet?.[key]?.[0] || {};
const totalFrom = (facet, key, field = "total") => Number(firstResult(facet, key)[field]) || 0;

router.get("/finance/summary", async (req, res) => {
    try {
        const now = new Date();
        const period = parsePeriod(
            req.query.month ?? String(now.getMonth() + 1),
            req.query.year ?? String(now.getFullYear())
        );
        if (!period) {
            return res.status(400).json({ success: false, message: "Choose a valid month and year" });
        }

        const sectionFilter = buildInclusiveSectionFilter(req);
        const periodRange = { $gte: period.start, $lt: period.end };
        const trendRange = { $gte: period.trendStart, $lt: period.end };

        const [studentSummary, salarySummary, expenseSummary, recentExpenses] = await Promise.all([
            Student.aggregate([
                { $match: sectionFilter },
                {
                    $facet: {
                        totals: [{
                            $group: {
                                _id: null,
                                totalFeesCollected: { $sum: { $ifNull: ["$feesPaid", 0] } },
                                outstandingFees: { $sum: { $ifNull: ["$feesDue", 0] } }
                            }
                        }],
                        payments: [
                            { $unwind: "$feePayments" },
                            { $match: { "feePayments.paidAt": trendRange } },
                            {
                                $group: {
                                    _id: { $dateToString: { format: "%Y-%m", date: "$feePayments.paidAt", timezone: "UTC" } },
                                    total: { $sum: "$feePayments.amount" }
                                }
                            }
                        ],
                        selectedMonthPayments: [
                            { $unwind: "$feePayments" },
                            { $match: { "feePayments.paidAt": periodRange } },
                            { $group: { _id: null, total: { $sum: "$feePayments.amount" } } }
                        ]
                    }
                }
            ]),
            TeacherSalary.aggregate([
                { $match: sectionFilter },
                {
                    $facet: {
                        totals: [
                            { $match: { status: "paid" } },
                            { $group: { _id: null, total: { $sum: { $ifNull: ["$netSalary", 0] } } } }
                        ],
                        payments: [
                            { $match: { status: "paid", paymentDate: trendRange } },
                            {
                                $group: {
                                    _id: { $dateToString: { format: "%Y-%m", date: "$paymentDate", timezone: "UTC" } },
                                    total: { $sum: { $ifNull: ["$netSalary", 0] } }
                                }
                            }
                        ],
                        selectedMonthPayments: [
                            { $match: { status: "paid", paymentDate: periodRange } },
                            { $group: { _id: null, total: { $sum: { $ifNull: ["$netSalary", 0] } } } }
                        ],
                        pendingSalaries: [
                            {
                                $match: {
                                    month: MONTH_NAMES[period.month - 1],
                                    year: String(period.year),
                                    status: { $ne: "paid" }
                                }
                            },
                            {
                                $lookup: {
                                    from: "users",
                                    localField: "teacherId",
                                    foreignField: "_id",
                                    as: "teacher"
                                }
                            },
                            { $unwind: { path: "$teacher", preserveNullAndEmptyArrays: true } },
                            {
                                $project: {
                                    _id: 1,
                                    teacherName: { $ifNull: ["$teacher.name", "Teacher"] },
                                    month: 1,
                                    year: 1,
                                    netSalary: 1,
                                    status: 1
                                }
                            }
                        ]
                    }
                }
            ]),
            Expense.aggregate([
                { $match: { ...sectionFilter } },
                {
                    $facet: {
                        totals: [{ $group: { _id: null, total: { $sum: "$amount" } } }],
                        payments: [
                            { $match: { spentAt: trendRange } },
                            {
                                $group: {
                                    _id: { $dateToString: { format: "%Y-%m", date: "$spentAt", timezone: "UTC" } },
                                    total: { $sum: "$amount" }
                                }
                            }
                        ],
                        selectedMonthPayments: [
                            { $match: { spentAt: periodRange } },
                            { $group: { _id: null, total: { $sum: "$amount" } } }
                        ]
                    }
                }
            ]),
            Expense.find({ ...sectionFilter, spentAt: periodRange })
                .sort({ spentAt: -1, createdAt: -1 })
                .limit(50)
                .lean()
        ]);

        const studentData = studentSummary[0] || {};
        const salaryData = salarySummary[0] || {};
        const expenseData = expenseSummary[0] || {};
        const paymentsByMonth = new Map();
        for (const [records, key] of [
            [studentData.payments || [], "feesCollected"],
            [salaryData.payments || [], "salariesPaid"],
            [expenseData.payments || [], "expenses"]
        ]) {
            for (const record of records) {
                const current = paymentsByMonth.get(record._id) || { month: record._id, feesCollected: 0, salariesPaid: 0, expenses: 0 };
                current[key] = Number(record.total) || 0;
                paymentsByMonth.set(record._id, current);
            }
        }

        const trend = [];
        for (let offset = 0; offset < 6; offset += 1) {
            const date = new Date(Date.UTC(period.year, period.month - 1 - offset, 1));
            const monthKey = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
            trend.unshift(paymentsByMonth.get(monthKey) || { month: monthKey, feesCollected: 0, salariesPaid: 0, expenses: 0 });
        }

        const totalFeesCollected = totalFrom(studentData, "totals", "totalFeesCollected");
        const totalSalariesPaid = totalFrom(salaryData, "totals");
        const totalExpenses = totalFrom(expenseData, "totals");
        const feesCollected = totalFrom(studentData, "selectedMonthPayments");
        const salariesPaid = totalFrom(salaryData, "selectedMonthPayments");
        const expenses = totalFrom(expenseData, "selectedMonthPayments");

        res.status(200).json({
            success: true,
            data: {
                month: period.month,
                year: period.year,
                totalFeesCollected,
                outstandingFees: totalFrom(studentData, "totals", "outstandingFees"),
                totalSalariesPaid,
                totalExpenses,
                availableBalance: totalFeesCollected - totalSalariesPaid - totalExpenses,
                period: {
                    feesCollected,
                    salariesPaid,
                    expenses,
                    netCashFlow: feesCollected - salariesPaid - expenses
                },
                trend,
                pendingSalaries: salaryData.pendingSalaries || [],
                recentExpenses
            }
        });
    } catch (error) {
        console.error("Error fetching finance summary:", error);
        res.status(500).json({ success: false, message: "Could not load the cash-flow summary" });
    }
});

router.post("/finance/expenses", async (req, res) => {
    try {
        const { description, category, amount, spentAt, paymentMethod, receiptNumber, notes, recordedBy } = req.body;
        const numericAmount = Number(amount);
        const expenseDate = spentAt ? new Date(spentAt) : new Date();

        if (typeof description !== "string" || !description.trim()) {
            return res.status(400).json({ success: false, message: "Tell us what the money was spent on" });
        }
        if (description.trim().length > 120) {
            return res.status(400).json({ success: false, message: "Description must be 120 characters or less" });
        }
        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            return res.status(400).json({ success: false, message: "Enter an amount greater than zero" });
        }
        if (!EXPENSE_CATEGORIES.includes(category)) {
            return res.status(400).json({ success: false, message: "Choose a valid expense type" });
        }
        if (Number.isNaN(expenseDate.getTime())) {
            return res.status(400).json({ success: false, message: "Choose a valid expense date" });
        }
        if (paymentMethod && !PAYMENT_METHODS.includes(paymentMethod)) {
            return res.status(400).json({ success: false, message: "Choose a valid payment method" });
        }

        const expense = await Expense.create({
            description: description.trim(),
            category,
            amount: numericAmount,
            spentAt: expenseDate,
            paymentMethod: paymentMethod || "cash",
            receiptNumber: typeof receiptNumber === "string" ? receiptNumber.trim() : "",
            notes: typeof notes === "string" ? notes.trim() : "",
            recordedBy: typeof recordedBy === "string" ? recordedBy.trim() : "",
            section: "englophone"
        });

        res.status(201).json({ success: true, data: expense, message: "Expense saved" });
    } catch (error) {
        console.error("Error recording expense:", error);
        res.status(500).json({ success: false, message: "Could not save this expense" });
    }
});

router.delete("/finance/expenses/:id", async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid expense record" });
        }
        const expense = await Expense.findOneAndDelete({
            _id: req.params.id,
            section: "englophone"
        });
        if (!expense) {
            return res.status(404).json({ success: false, message: "Expense record not found" });
        }
        res.status(200).json({ success: true, message: "Expense record removed" });
    } catch (error) {
        console.error("Error removing expense:", error);
        res.status(500).json({ success: false, message: "Could not remove this expense record" });
    }
});

router.get("/finance/expenses", async (req, res) => {
    try {
        const filter = buildInclusiveSectionFilter(req);
        const { month, year } = req.query;
        if (month !== undefined || year !== undefined) {
            const now = new Date();
            const period = parsePeriod(
                month ?? String(now.getMonth() + 1),
                year ?? String(now.getFullYear())
            );
            if (!period) {
                return res.status(400).json({ success: false, message: "Choose a valid month and year" });
            }
            filter.spentAt = { $gte: period.start, $lt: period.end };
        }
        const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);
        const expenses = await Expense.find(filter)
            .sort({ spentAt: -1, createdAt: -1 })
            .limit(limit)
            .lean();
        res.status(200).json({ success: true, data: expenses });
    } catch (error) {
        console.error("Error fetching expenses:", error);
        res.status(500).json({ success: false, message: "Could not load expense records" });
    }
});

export default router;
