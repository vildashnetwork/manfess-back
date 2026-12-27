import assert from "node:assert/strict";
import test from "node:test";
import { accessStatus, isAppAccessExempt } from "../routes/appAccess.js";

const cycleStartedAt = new Date("2026-01-01T12:00:00.000Z");
const baseSettings = {
  cycleStartedAt,
  paymentConfirmedAt: null,
  manuallyBlocked: false,
};

test("keeps access active until the 30-day payment deadline", () => {
  const status = accessStatus(
    baseSettings,
    new Date("2026-01-31T11:59:59.999Z"),
  );

  assert.equal(status.blocked, false);
  assert.equal(status.dueAt, "2026-01-31T12:00:00.000Z");
});

test("blocks access at the 30-day payment deadline", () => {
  const status = accessStatus(
    baseSettings,
    new Date("2026-01-31T12:00:00.000Z"),
  );

  assert.equal(status.blocked, true);
  assert.equal(status.blockedReason, "payment_due");
});

test("manual blocking takes effect before the payment deadline", () => {
  const status = accessStatus(
    { ...baseSettings, manuallyBlocked: true },
    new Date("2026-01-02T12:00:00.000Z"),
  );

  assert.equal(status.blocked, true);
  assert.equal(status.blockedReason, "manual");
});

test("keeps the limited login slideshow available without opening the full gallery", () => {
  assert.equal(isAppAccessExempt("/login-gallery", "GET"), true);
  assert.equal(isAppAccessExempt("/gallery", "GET"), false);
});
