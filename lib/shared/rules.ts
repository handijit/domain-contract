import { addDays, daysBetween } from "@handijitcom/date";
import { asKurus, asPct2, percentOf } from "@handijitcom/decimal";
import { isHoliday } from "@handijitcom/tr-codes";

import type {
  ContractStatus,
  EffectiveTerms,
  ObligationState,
  ObligationStatus,
} from "../types/model";
import { PREPARATION_STATUSES } from "./constants";

// The module's rules, pure: the status flow, the term in force on a day, the last notice day,
// the days left and the expiry threshold, a renewal's amount, an obligation's state and a
// visit's holiday flag. Day arithmetic is `@handijitcom/date`'s, money `@handijitcom/decimal`'s
// and the holiday calendar `@handijitcom/tr-codes`'.

/** Where a contract may go from each status (`setStatus`; a renewal brings an ended one back). */
const STATUS_FLOW: Readonly<Record<ContractStatus, readonly ContractStatus[]>> =
  Object.freeze({
    draft: ["negotiation", "approval", "signing", "active"],
    negotiation: ["draft", "approval", "signing", "active"],
    approval: ["draft", "negotiation", "signing", "active"],
    signing: ["draft", "negotiation", "approval", "active"],
    active: ["ended", "terminated", "not_renewed"],
    ended: ["not_renewed"],
    terminated: [],
    not_renewed: [],
  });

/** Whether a contract may move from one status to another. */
const canMoveTo = (from: ContractStatus, to: ContractStatus): boolean =>
  STATUS_FLOW[from].includes(to);

/** Whether a contract is still being prepared (taslak, müzakerede, onayda, imzada). */
const isPreparation = (status: ContractStatus): boolean =>
  (PREPARATION_STATUSES as readonly string[]).includes(status);

/** The last day notice can be given (son ihbar günü): the end less the notice days. */
const lastNoticeDay = (
  endsOn: string,
  noticeDays: number | null
): string | null => (noticeDays === null ? null : addDays(endsOn, -noticeDays));

/** The terms of one term of a contract: its start, end, amount and notice period. */
type TermsBase = {
  startsOn: string;
  endsOn: string;
  amount: number | null;
  noticeDays: number | null;
};

/** A renewal as the terms read it: the day its term starts, and the term it replaced. */
type RenewalTerms = { startsOn: string; previous: TermsBase };

/**
 * The term in force on a day: the latest one (the contract's own columns), or, for a day before
 * it started, the one its renewal replaced, and so on back (renewals latest first). A day before
 * the first term reads the first.
 */
const termOn = (
  latest: TermsBase,
  renewals: readonly RenewalTerms[],
  asOf: string
): TermsBase => {
  let term = latest;
  for (const renewal of renewals) {
    if (asOf >= term.startsOn) break;
    term = renewal.previous;
  }
  return term;
};

/** A term as the contract reads it: its own terms and its last notice day. */
const effectiveTerms = (term: TermsBase): EffectiveTerms => ({
  startsOn: term.startsOn,
  endsOn: term.endsOn,
  amount: term.amount,
  noticeDays: term.noticeDays,
  lastNoticeOn: lastNoticeDay(term.endsOn, term.noticeDays),
});

/** Days from `asOf` to the end (0 on the last day, negative after it). */
const remainingDays = (endsOn: string, asOf: string): number =>
  daysBetween(asOf, endsOn);

/**
 * The smallest threshold the days left are within: 25 days of 180, 90, 60, 30 is 30, 30 days is
 * 30, 31 is 60. Null after the end (negative days) and past the largest threshold.
 */
const expiryThreshold = (
  days: number,
  thresholds: readonly number[]
): number | null =>
  days < 0
    ? null
    : ([...thresholds].sort((a, b) => a - b).find((each) => days <= each) ??
      null);

/**
 * A renewal's amount: the amount in force and the increase on it (`Pct2`), rounded half away
 * from zero once (`percentOf`): 10 000,00 TL at %12,5 is 11 250,00 TL; 999,99 TL at %33,33 is
 * 1 333,29 TL.
 */
const renewalAmount = (amount: number, increasePct2: number): number =>
  amount + percentOf(asKurus(amount), asPct2(increasePct2));

/** The day a renewal task opens: the end less the renewal task days (yenileme görev günü). */
const renewalTaskDay = (endsOn: string, days: number): string =>
  addDays(endsOn, -days);

/** An obligation's state on a day: an open one whose last day has passed is overdue. */
const obligationState = (
  status: ObligationStatus,
  dueOn: string,
  asOf: string
): ObligationState => (status === "open" && dueOn < asOf ? "overdue" : status);

/** The last day of a horizon of `days` days from `from`, both counted: 90 days from 1 Jan. */
const horizonEnd = (from: string, days: number): string =>
  addDays(from, days - 1);

/**
 * A visit's holiday flag (tatil işareti): its rule moved it off a weekend or a holiday, or it is
 * due on a Turkish public holiday (an eve's half day not counted). A day outside the holiday
 * calendar's years is not flagged.
 */
const holidayFlag = (plannedOn: string, dueOn: string): boolean => {
  if (plannedOn !== dueOn) return true;
  try {
    return isHoliday(dueOn);
  } catch {
    return false;
  }
};

export {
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
};
export type { RenewalTerms, TermsBase };
