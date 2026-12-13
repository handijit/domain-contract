import type { CalendarRule } from "@handijitcom/recurrence";

import type {
  CALENDAR_KINDS,
  CONTRACT_KINDS,
  CONTRACT_STATUSES,
  OBLIGATION_KINDS,
  OBLIGATION_STATES,
  OBLIGATION_STATUSES,
  RENEWAL_TYPES,
  REVISION_KINDS,
  SIDES,
  SUBJECT_TYPES,
  VISIT_STATUSES,
} from "../shared/constants";
import type {
  ContractId,
  ObligationId,
  RevisionId,
  ScopeLineId,
  VisitId,
} from "./ids";

type ContractKind = (typeof CONTRACT_KINDS)[number];
type ContractStatus = (typeof CONTRACT_STATUSES)[number];
type RenewalType = (typeof RENEWAL_TYPES)[number];
type Side = (typeof SIDES)[number];
type RevisionKind = (typeof REVISION_KINDS)[number];
type ObligationKind = (typeof OBLIGATION_KINDS)[number];
type ObligationStatus = (typeof OBLIGATION_STATUSES)[number];
type ObligationState = (typeof OBLIGATION_STATES)[number];
type VisitStatus = (typeof VISIT_STATUSES)[number];
type CalendarKind = (typeof CALENDAR_KINDS)[number];
type SubjectType = (typeof SUBJECT_TYPES)[number];

/**
 * A record of another package, a polymorphic reference (ORTAK §2): `type` is
 * `<package short name>.<entity>` (`asset.object`, `workorder.work_order`, `reminder.task`).
 */
type Ref = { type: string; id: string };

/** What a scope line covers: a location of the account or an object. */
type Subject = { type: SubjectType; id: string };

/** What every record carries besides its id: the optimistic lock and its instants. */
type RecordMeta = { version: number; createdAt: string; updatedAt: string };

/** The terms of the term in force on a day. */
type EffectiveTerms = {
  startsOn: string;
  endsOn: string;
  /** In the contract's currency's minor unit (`Kurus`). */
  amount: number | null;
  noticeDays: number | null;
  /** The last day notice can be given: the end less the notice days (son ihbar günü). */
  lastNoticeOn: string | null;
};

/** A contract, read with its term in force and the days left on a day. */
type Contract = RecordMeta & {
  id: ContractId;
  /** The number the user gives it, unique among live contracts without regard to case. */
  contractNo: string | null;
  title: string | null;
  kind: ContractKind;
  /** The customer's account (`domain-party`'s `party_account`). */
  accountId: string;
  /** The user responsible for it (sorumlu). */
  responsibleUserId: string | null;
  currency: string;
  /** The period value (dönem bedeli) of the latest term, in the currency's minor unit. */
  amount: number | null;
  /** How it is paid (ödeme düzeni): the program's code (`monthly`, `yearly`). */
  paymentTerms: string | null;
  /** The day it first came into force. */
  startsOn: string;
  /** The day the latest term started (its `startsOn` until a renewal). */
  termStartsOn: string;
  /** The end of the latest term. */
  endsOn: string;
  renewalType: RenewalType;
  noticeDays: number | null;
  /** Days before the end the renewal task opens (yenileme görev günü). */
  renewalTaskDays: number;
  /** The increase a renewal applies by default (artış oranı), `Pct2`. */
  increasePct2: number | null;
  scopeNote: string | null;
  outOfScopeNote: string | null;
  status: ContractStatus;
  terminatedOn: string | null;
  terminationReason: string | null;
  /** Why it was not renewed (kayıp nedeni). */
  lostReason: string | null;
  /** The firm it was lost to (geçilen firma). */
  lostTo: string | null;
  note: string | null;
  /** The term in force on the day it was read for. */
  effective: EffectiveTerms;
  /** Days from that day to the end (0 on the last day, negative after it). */
  remainingDays: number;
};

/** A revision of a contract: a draft exchanged, or a renewal with the term it replaced. */
type Revision = RecordMeta & {
  id: RevisionId;
  contractId: ContractId;
  /** 1, 2, 3 … among the contract's live revisions. */
  revisionNo: number;
  kind: RevisionKind;
  revisedOn: string;
  /** Who sent the draft (gönderen taraf). */
  sender: Side | null;
  /** What changed (değişiklik özeti). */
  summary: string | null;
  /** The file of this revision (`attachment.document`). */
  file: Ref | null;
  currency: string;
  /** A renewal's new term and amount, and the increase it applied. */
  startsOn: string | null;
  endsOn: string | null;
  amount: number | null;
  increasePct2: number | null;
  /** What a renewal replaced, so undoing it restores the contract. */
  previousStartsOn: string | null;
  previousEndsOn: string | null;
  previousAmount: number | null;
  previousNoticeDays: number | null;
  previousStatus: ContractStatus | null;
};

/** A scope line (kapsam satırı): what the contract covers, and how often. */
type ScopeLine = RecordMeta & {
  id: ScopeLineId;
  contractId: ContractId;
  /** The location or object it covers. */
  subject: Subject;
  serviceCode: string;
  description: string | null;
  /**
   * How often the service happens (sıklık kuralı), `@handijitcom/recurrence`'s calendar rule;
   * its `nonBusinessDay` is the holiday behaviour (tatil davranışı).
   */
  frequencyRule: CalendarRule | null;
  /** `Qty4`. */
  quantity: number | null;
  /** `Price4`, in the contract's currency. */
  unitPrice: number | null;
  note: string | null;
};

/** A visit generated from a scope line's rule, once per occurrence. */
type Visit = RecordMeta & {
  id: VisitId;
  contractId: ContractId;
  scopeLineId: ScopeLineId;
  /** The occurrence's stable key from the rule (tekil oluşum anahtarı). */
  occurrenceKey: string;
  /** The day the rule planned. */
  plannedOn: string;
  /** The day it is due, after the holiday behaviour moved it. */
  dueOn: string;
  /** Moved off a holiday or a weekend, or due on a public holiday (tatil işareti). */
  holiday: boolean;
  status: VisitStatus;
  doneOn: string | null;
  /** The planned work order made for it (`workorder.work_order`). */
  workOrder: Ref | null;
  /** Why it was missed or cancelled (açıklama). */
  reason: string | null;
};

/** An obligation (yükümlülük): something one side owes by a day, perhaps again and again. */
type Obligation = RecordMeta & {
  id: ObligationId;
  contractId: ContractId;
  kind: ObligationKind;
  /** The side that owes it (taraf). */
  party: Side;
  title: string;
  dueOn: string;
  /** When it comes again (tekrar kuralı); completing it opens the next one. */
  recurrenceRule: CalendarRule | null;
  responsibleUserId: string | null;
  status: ObligationStatus;
  /** Its state on the day it was read for. */
  state: ObligationState;
  doneOn: string | null;
  cancelReason: string | null;
  /** The evidence (kanıt belgesi, `attachment.document`, or the renewal revision). */
  evidence: Ref | null;
  /** The task that follows it up (`reminder.task`). */
  task: Ref | null;
  /** The obligation whose completion opened this one. */
  previousId: ObligationId | null;
  note: string | null;
};

/** One date of the calendar. */
type CalendarItem = {
  on: string;
  kind: CalendarKind;
  contractId: ContractId;
  /** The obligation, for an obligation's last day. */
  obligationId: ObligationId | null;
};

/** A contract that ends within the largest threshold. */
type ExpiringContract = {
  contract: Contract;
  remainingDays: number;
  /** The smallest threshold the days left are within (30 of 180, 90, 60, 30). */
  threshold: number;
};

/** What a renewal scan found: the renewal obligations it opened and those already open. */
type RenewalScan = { created: Obligation[]; existing: Obligation[] };

/** Why a coverage check says what it says. */
type CoverageReason =
  "covered" | "no_contract" | "not_in_scope" | "service_not_in_scope";

/** Whether a piece of work is covered by a contract in force. */
type Coverage = {
  covered: boolean;
  reason: CoverageReason;
  /** The contract in force it was checked against. */
  contract: Contract | null;
  /** The scope line that covers it. */
  line: ScopeLine | null;
  /** The warning to show when it is not covered (kapsam dışı uyarısı). */
  warning: string | null;
  outOfScopeNote: string | null;
};

/** What a visit run made. */
type VisitGeneration = {
  from: string;
  to: string;
  created: Visit[];
  /** Occurrences that already had their visit. */
  existing: number;
};

/** An obligation completed, and the next one its rule opened. */
type ObligationCompletion = { obligation: Obligation; next: Obligation | null };

export type {
  CalendarItem,
  CalendarKind,
  Contract,
  ContractKind,
  ContractStatus,
  Coverage,
  CoverageReason,
  EffectiveTerms,
  ExpiringContract,
  Obligation,
  ObligationCompletion,
  ObligationKind,
  ObligationState,
  ObligationStatus,
  RecordMeta,
  Ref,
  RenewalScan,
  RenewalType,
  Revision,
  RevisionKind,
  ScopeLine,
  Side,
  Subject,
  SubjectType,
  Visit,
  VisitGeneration,
  VisitStatus,
};
