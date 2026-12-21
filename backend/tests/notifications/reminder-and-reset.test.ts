import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isInvestmentItem } from "../../src/modules/notifications/reminder.service.js";
import { buildPasswordResetUrl } from "../../src/modules/auth/mailer.service.js";

describe("reminder.service & mailer helpers", () => {
  it("detects investment/SIP items by category or name", () => {
    assert.equal(isInvestmentItem("HDFC Midcap SIP", null), true);
    assert.equal(isInvestmentItem("Auto Debit #8821", "Investments"), true);
    assert.equal(isInvestmentItem("Zerodha Coin Monthly", "Other Expense"), true);
    assert.equal(isInvestmentItem("Netflix India", "Subscriptions"), false);
  });

  it("builds valid HTTPS password reset links ignoring native origins", () => {
    const prevUrl = process.env.FRONTEND_URL;
    const prevHost = process.env.FRONTEND_HOST;
    try {
      delete process.env.FRONTEND_URL;
      delete process.env.FRONTEND_HOST;
      const fromWeb = buildPasswordResetUrl("https://finpilot-web-o29o.onrender.com", "abc+123");
      assert.equal(fromWeb, "https://finpilot-web-o29o.onrender.com/reset-password?token=abc%2B123");

      const fromCapacitor = buildPasswordResetUrl("https://localhost", "tok");
      assert.ok(fromCapacitor.startsWith("http"));
      assert.ok(fromCapacitor.includes("/reset-password?token=tok"));
    } finally {
      if (prevUrl !== undefined) process.env.FRONTEND_URL = prevUrl;
      if (prevHost !== undefined) process.env.FRONTEND_HOST = prevHost;
    }
  });
});
