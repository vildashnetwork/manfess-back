import express from "express";
import AppAccessSettings from "../models/AppAccessSettings.js";
import { requireSignedInUser } from "../utils/sessionAuth.js";

const ACCESS_SETTINGS_ID = "school";
const BILLING_CYCLE_MS = 30 * 24 * 60 * 60 * 1000;
const router = express.Router();

async function getSettings() {
  const now = new Date();
  try {
    return await AppAccessSettings.findOneAndUpdate(
      { _id: ACCESS_SETTINGS_ID },
      { $setOnInsert: { cycleStartedAt: now, manuallyBlocked: false } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const settings = await AppAccessSettings.findById(ACCESS_SETTINGS_ID);
    if (!settings) throw error;
    return settings;
  }
}

export function accessStatus(settings, now = new Date()) {
  const dueAt = new Date(settings.cycleStartedAt.getTime() + BILLING_CYCLE_MS);
  const paymentDue = now >= dueAt;
  const blocked = settings.manuallyBlocked || paymentDue;

  return {
    amountUsd: 10,
    cycleDays: 30,
    cycleStartedAt: settings.cycleStartedAt.toISOString(),
    dueAt: dueAt.toISOString(),
    paymentConfirmedAt: settings.paymentConfirmedAt?.toISOString() ?? null,
    manuallyBlocked: settings.manuallyBlocked,
    blocked,
    blockedReason: settings.manuallyBlocked ? "manual" : paymentDue ? "payment_due" : null,
  };
}

export function isAppAccessExempt(path, method) {
  return (
    path === "/access-status" ||
    path === "/access-control" ||
    path === "/login-gallery" ||
    (method === "POST" && path === "/login")
  );
}

async function sendAccessStatus(res) {
  const settings = await getSettings();
  return res.json({ success: true, data: accessStatus(settings) });
}

router.get("/access-status", async (req, res) => {
  try {
    await sendAccessStatus(res);
  } catch (error) {
    console.error("Could not read MANFESS app access status:", error);
    res.status(503).json({
      success: false,
      message: "Could not check MANFESS server payment status. Please try again.",
    });
  }
});

router.patch("/access-control", requireSignedInUser, async (req, res) => {
  if (!["admin", "super_admin"].includes(req.signedInUser.role)) {
    return res.status(403).json({
      success: false,
      message: "Only an administrator can manage MANFESS app access.",
    });
  }

  const action = req.body?.action;
  if (!["confirm-payment", "block", "unblock"].includes(action)) {
    return res.status(400).json({
      success: false,
      message: "Choose confirm-payment, block, or unblock.",
    });
  }

  try {
    const now = new Date();
    const updates = action === "confirm-payment"
      ? {
          cycleStartedAt: now,
          paymentConfirmedAt: now,
          paymentConfirmedBy: req.signedInUser._id,
          manuallyBlocked: false,
          manuallyBlockedAt: null,
          manuallyBlockedBy: null,
        }
      : action === "block"
        ? {
            manuallyBlocked: true,
            manuallyBlockedAt: now,
            manuallyBlockedBy: req.signedInUser._id,
          }
        : {
            manuallyBlocked: false,
            manuallyBlockedAt: null,
            manuallyBlockedBy: null,
          };

    const settings = await AppAccessSettings.findOneAndUpdate(
      { _id: ACCESS_SETTINGS_ID },
      {
        $set: updates,
        $setOnInsert: { cycleStartedAt: now },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true },
    );

    return res.json({
      success: true,
      data: accessStatus(settings),
      message: action === "confirm-payment"
        ? "The $10 server payment is confirmed. Access is open for 30 days."
        : action === "block"
          ? "MANFESS access is blocked for non-admin users."
          : "The manual block is removed. Access remains blocked if payment is overdue.",
    });
  } catch (error) {
    console.error("Could not update MANFESS app access:", error);
    return res.status(500).json({
      success: false,
      message: "Could not update MANFESS app access. Please try again.",
    });
  }
});

export async function enforceAppAccess(req, res, next) {
  if (isAppAccessExempt(req.path, req.method)) return next();

  try {
    const settings = await getSettings();
    const status = accessStatus(settings);
    if (!status.blocked) return next();

    const sendBlocked = () => res.status(403).json({
      success: false,
      code: "APP_ACCESS_BLOCKED",
      message: status.blockedReason === "payment_due"
        ? "The $10 MANFESS server payment is due. Please contact your administrator."
        : "MANFESS access has been paused. Please contact your administrator about the $10 server payment.",
      data: status,
    });

    if (!(req.get("authorization") || "").startsWith("Bearer ")) return sendBlocked();

    return requireSignedInUser(req, res, () => {
      if (["admin", "super_admin"].includes(req.signedInUser.role)) return next();
      return sendBlocked();
    });
  } catch (error) {
    console.error("Could not enforce MANFESS app access:", error);
    return res.status(503).json({
      success: false,
      message: "Could not check MANFESS server payment status. Please try again.",
    });
  }
}

export default router;
