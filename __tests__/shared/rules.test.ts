import { describe, expect, test } from "vitest";

import {
  canMoveTo,
  effectiveTerms,
  expiryThreshold,
  holidayFlag,
  horizonEnd,
  isPreparation,
  lastNoticeDay,
  obligationState,
  remainingDays,
  renewalAmount,
  renewalTaskDay,
  STATUS_FLOW,
  termOn,
} from "../../lib/index";

const BASE = {
  startsOn: "2026-01-01",
  endsOn: "2026-12-31",
  amount: 100_000,
  noticeDays: 30,
};

describe("the status flow", () => {
  test("preparation statuses move among each other and into force; nothing leaves a closed one", () => {
    expect(canMoveTo("draft", "approval")).toBe(true);
    expect(canMoveTo("signing", "draft")).toBe(true);
    expect(canMoveTo("approval", "active")).toBe(true);
    expect(canMoveTo("draft", "ended")).toBe(false);
    expect(canMoveTo("active", "terminated")).toBe(true);
    expect(canMoveTo("active", "draft")).toBe(false);
    expect(canMoveTo("ended", "not_renewed")).toBe(true);
    expect(canMoveTo("ended", "active")).toBe(false);
    expect(STATUS_FLOW.terminated).toEqual([]);
    expect(STATUS_FLOW.not_renewed).toEqual([]);
    expect(isPreparation("negotiation")).toBe(true);
    expect(isPreparation("active")).toBe(false);
  });
});

describe("the term in force", () => {
  test("the last notice day is the end less the notice days, also across a month and a leap day", () => {
    expect(lastNoticeDay("2026-12-31", 30)).toBe("2026-12-01");
    expect(lastNoticeDay("2026-12-31", 0)).toBe("2026-12-31");
    expect(lastNoticeDay("2028-03-01", 1)).toBe("2028-02-29");
    expect(lastNoticeDay("2027-03-01", 1)).toBe("2027-02-28");
    expect(lastNoticeDay("2026-12-31", null)).toBeNull();
  });

  test("a day before a renewal's term reads the term it replaced, and so on back", () => {
    const second = { ...BASE, startsOn: "2027-01-01", endsOn: "2027-12-31" };
    const third = {
      ...BASE,
      startsOn: "2028-01-01",
      endsOn: "2028-12-31",
      amount: 120_000,
    };
    const renewals = [
      { startsOn: "2028-01-01", previous: second },
      { startsOn: "2027-01-01", previous: BASE },
    ];
    expect(termOn(third, renewals, "2028-06-01")).toBe(third);
    expect(termOn(third, renewals, "2027-06-01")).toBe(second);
    expect(termOn(third, renewals, "2026-06-01")).toBe(BASE);
    expect(termOn(third, renewals, "2020-01-01")).toBe(BASE);
    expect(termOn(BASE, [], "2020-01-01")).toBe(BASE);
    expect(effectiveTerms(BASE)).toEqual({
      ...BASE,
      lastNoticeOn: "2026-12-01",
    });
  });

  test("days left: 0 on the last day, negative after it", () => {
    expect(remainingDays("2026-12-31", "2026-12-01")).toBe(30);
    expect(remainingDays("2026-12-31", "2026-12-31")).toBe(0);
    expect(remainingDays("2026-12-31", "2027-01-01")).toBe(-1);
  });

  test("the expiry threshold is the smallest one the days are within", () => {
    const thresholds = [180, 90, 60, 30];
    expect(expiryThreshold(0, thresholds)).toBe(30);
    expect(expiryThreshold(30, thresholds)).toBe(30);
    expect(expiryThreshold(31, thresholds)).toBe(60);
    expect(expiryThreshold(180, thresholds)).toBe(180);
    expect(expiryThreshold(181, thresholds)).toBeNull();
    expect(expiryThreshold(-1, thresholds)).toBeNull();
  });
});

describe("renewals", () => {
  test("the amount grows by the increase, rounded half away from zero once", () => {
    expect(renewalAmount(1_000_000, 1250)).toBe(1_125_000);
    expect(renewalAmount(99_999, 3333)).toBe(133_329);
    expect(renewalAmount(100_000, 0)).toBe(100_000);
    expect(renewalAmount(100_000, -10_000)).toBe(0);
    expect(renewalAmount(5, 1000)).toBe(6);
    expect(renewalAmount(0, 2000)).toBe(0);
  });

  test("the renewal task opens the given days before the end", () => {
    expect(renewalTaskDay("2026-12-31", 60)).toBe("2026-11-01");
    expect(renewalTaskDay("2026-12-31", 0)).toBe("2026-12-31");
  });
});

describe("obligations and visits", () => {
  test("an open obligation is overdue the day after its last day", () => {
    expect(obligationState("open", "2026-11-12", "2026-11-12")).toBe("open");
    expect(obligationState("open", "2026-11-12", "2026-11-13")).toBe("overdue");
    expect(obligationState("done", "2026-11-12", "2026-12-01")).toBe("done");
    expect(obligationState("cancelled", "2026-11-12", "2026-12-01")).toBe(
      "cancelled"
    );
  });

  test("a horizon of n days ends n − 1 days after its first day", () => {
    expect(horizonEnd("2026-11-12", 90)).toBe("2027-02-09");
    expect(horizonEnd("2026-11-12", 1)).toBe("2026-11-12");
    expect(horizonEnd("2028-02-28", 2)).toBe("2028-02-29");
  });

  test("a visit is flagged when moved, or due on a public holiday; an eve and far years are not", () => {
    expect(holidayFlag("2026-11-15", "2026-11-16")).toBe(true);
    expect(holidayFlag("2026-10-29", "2026-10-29")).toBe(true);
    expect(holidayFlag("2026-10-28", "2026-10-28")).toBe(false);
    expect(holidayFlag("2026-11-12", "2026-11-12")).toBe(false);
    expect(holidayFlag("2099-10-29", "2099-10-29")).toBe(false);
  });
});
