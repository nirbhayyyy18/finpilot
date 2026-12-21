import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isInvestmentItem } from "../../src/modules/notifications/reminder.service.js";

describe("reminder.service helpers", () => {
  it("detects investment/SIP items by category or name", () => {
    assert.equal(isInvestmentItem("HDFC Midcap SIP", null), true);
    assert.equal(isInvestmentItem("Auto Debit #8821", "Investments"), true);
    assert.equal(isInvestmentItem("Zerodha Coin Monthly", "Other Expense"), true);
    assert.equal(isInvestmentItem("Netflix India", "Subscriptions"), false);
  });
});
