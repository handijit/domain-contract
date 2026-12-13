// The module's fixed lists and limits.

/**
 * A contract's kind (service engine §4.2): a maintenance contract (bakım), a corporate agreement
 * (kurumsal anlaşma) and a safekeeping contract (saklama: a tyre hotel's season).
 */
const CONTRACT_KINDS = ["maintenance", "corporate", "safekeeping"] as const;

/**
 * A contract's status: taslak, müzakerede, onayda, imzada (before it is in force), yürürlükte,
 * sona erdi, feshedildi, yenilenmedi.
 */
const CONTRACT_STATUSES = [
  "draft",
  "negotiation",
  "approval",
  "signing",
  "active",
  "ended",
  "terminated",
  "not_renewed",
] as const;

/** The statuses before a contract is in force, between which it moves freely. */
const PREPARATION_STATUSES = [
  "draft",
  "negotiation",
  "approval",
  "signing",
] as const;

/** How a contract renews: by itself (kendiliğinden), on notice (bildirimli) or not at all. */
const RENEWAL_TYPES = ["automatic", "notice", "none"] as const;

/** A side of a contract: the company itself or the customer. */
const SIDES = ["us", "counterparty"] as const;

/** A revision: a draft exchanged with the customer, or a renewal for a new term. */
const REVISION_KINDS = ["draft", "renewal"] as const;

/** An obligation's kind (teslim, ödeme, fiyat güncelleme, poliçe, teminat, rapor, yenileme). */
const OBLIGATION_KINDS = [
  "delivery",
  "payment",
  "price_update",
  "insurance",
  "guarantee",
  "report",
  "renewal",
  "other",
] as const;

/** An obligation's stored status. */
const OBLIGATION_STATUSES = ["open", "done", "cancelled"] as const;

/** An obligation's state on a day: an open one past its last day is overdue. */
const OBLIGATION_STATES = ["open", "overdue", "done", "cancelled"] as const;

/** A visit's status: planlandı, yapıldı, yapılmadı, iptal edildi. */
const VISIT_STATUSES = ["planned", "done", "missed", "cancelled"] as const;

/** What a scope line covers: a location of the account or an object (ORTAK §2 type values). */
const SUBJECT_TYPES = ["party.location", "asset.object"] as const;

/** The dates the calendar shows. */
const CALENDAR_KINDS = ["end", "notice", "renewal", "obligation"] as const;

/** The visit horizon the service engine generates: 90 days from today. */
const DEFAULT_HORIZON_DAYS = 90;
/** The longest horizon one run may generate. */
const MAX_HORIZON_DAYS = 366;

/** The day thresholds of the expiry calendar. */
const DEFAULT_EXPIRY_THRESHOLDS: readonly number[] = Object.freeze([
  180, 90, 60, 30,
]);

/** The most days of a notice period, a renewal task's lead and an expiry threshold. */
const MAX_DAYS = 3650;

/** An increase (artış oranı), `Pct2`: from −100 % to +1000 %. */
const MIN_PCT2 = -10_000;
const MAX_PCT2 = 100_000;

/** The largest amount, in the currency's minor unit (10 trillion lira). */
const MAX_AMOUNT = 1_000_000_000_000_000;

/** The largest quantity (`Qty4`) and unit price (`Price4`) of a scope line. */
const MAX_QUANTITY = 1_000_000_000_000;
const MAX_PRICE = 1_000_000_000_000_000;

/**
 * The days a date may name: a typo of a year (20266) or a far year never reaches the day
 * arithmetic.
 */
const MIN_DATE = "1900-01-01";
const MAX_DATE = "2999-12-31";

/** The polymorphic type values of the module's records (ORTAK §2). */
const CONTRACT_RECORD_TYPES = Object.freeze({
  contract: "contract.contract",
  revision: "contract.revision",
  scopeLine: "contract.scope_line",
  visit: "contract.visit",
  obligation: "contract.obligation",
});

export {
  CALENDAR_KINDS,
  CONTRACT_KINDS,
  CONTRACT_RECORD_TYPES,
  CONTRACT_STATUSES,
  DEFAULT_EXPIRY_THRESHOLDS,
  DEFAULT_HORIZON_DAYS,
  MAX_AMOUNT,
  MAX_DATE,
  MAX_DAYS,
  MAX_HORIZON_DAYS,
  MAX_PCT2,
  MAX_PRICE,
  MAX_QUANTITY,
  MIN_DATE,
  MIN_PCT2,
  OBLIGATION_KINDS,
  OBLIGATION_STATES,
  OBLIGATION_STATUSES,
  PREPARATION_STATUSES,
  RENEWAL_TYPES,
  REVISION_KINDS,
  SIDES,
  SUBJECT_TYPES,
  VISIT_STATUSES,
};
