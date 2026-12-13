import type { Row } from "@handijitcom/data";
import { ruleFromJson } from "@handijitcom/recurrence";
import type { CalendarRule } from "@handijitcom/recurrence";

import {
  effectiveTerms,
  obligationState,
  remainingDays,
  termOn,
} from "@handijitcom/domain-contract";
import type {
  Contract,
  ContractId,
  ContractKind,
  ContractStatus,
  Obligation,
  ObligationId,
  ObligationKind,
  ObligationStatus,
  Ref,
  RenewalTerms,
  RenewalType,
  Revision,
  RevisionId,
  RevisionKind,
  ScopeLine,
  ScopeLineId,
  Side,
  Subject,
  Visit,
  VisitId,
  VisitStatus,
} from "@handijitcom/domain-contract";

// Rows as the module's records: snake_case columns to camelCase fields, references to `{ type,
// id }`, rule text parsed, a contract's term in force read with its renewals.

const text = (value: unknown): string | null =>
  value === null ? null : (value as string);
const whole = (value: unknown): number | null =>
  value === null ? null : (value as number);

const meta = (row: Row) => ({
  version: row.version as number,
  createdAt: row.created_at as string,
  updatedAt: row.updated_at as string,
});

/** A polymorphic reference from its two columns. */
const refOf = (type: unknown, id: unknown): Ref | null =>
  type === null ? null : { type: type as string, id: id as string };

/** A stored rule, read back; the service writes only checked rules. */
const ruleOf = (json: unknown): CalendarRule | null =>
  json === null ? null : (ruleFromJson(json as string) as CalendarRule);

/** A renewal revision row as the rules read it: its term's start and the term it replaced. */
const renewalTerms = (row: Row): RenewalTerms => ({
  startsOn: row.starts_on as string,
  previous: {
    startsOn: row.previous_starts_on as string,
    endsOn: row.previous_ends_on as string,
    amount: whole(row.previous_amount),
    noticeDays: whole(row.previous_notice_days),
  },
});

/**
 * A contract row, read on `asOf` with its renewal revisions (latest first): the terms of the
 * term in force that day, and the days left to the end of the latest term.
 */
const toContract = (
  row: Row,
  renewals: readonly Row[],
  asOf: string
): Contract => {
  const latest = {
    startsOn: row.term_starts_on as string,
    endsOn: row.ends_on as string,
    amount: whole(row.amount),
    noticeDays: whole(row.notice_days),
  };
  return {
    id: row.id as ContractId,
    ...meta(row),
    contractNo: text(row.contract_no),
    title: text(row.title),
    kind: row.kind as ContractKind,
    accountId: row.account_id as string,
    responsibleUserId: text(row.responsible_user_id),
    currency: row.currency as string,
    amount: latest.amount,
    paymentTerms: text(row.payment_terms),
    startsOn: row.starts_on as string,
    termStartsOn: latest.startsOn,
    endsOn: latest.endsOn,
    renewalType: row.renewal_type as RenewalType,
    noticeDays: latest.noticeDays,
    renewalTaskDays: row.renewal_task_days as number,
    increasePct2: whole(row.increase_pct2),
    scopeNote: text(row.scope_note),
    outOfScopeNote: text(row.out_of_scope_note),
    status: row.status as ContractStatus,
    terminatedOn: text(row.terminated_on),
    terminationReason: text(row.termination_reason),
    lostReason: text(row.lost_reason),
    lostTo: text(row.lost_to),
    note: text(row.note),
    effective: effectiveTerms(termOn(latest, renewals.map(renewalTerms), asOf)),
    remainingDays: remainingDays(latest.endsOn, asOf),
  };
};

const toRevision = (row: Row): Revision => ({
  id: row.id as RevisionId,
  ...meta(row),
  contractId: row.contract_id as ContractId,
  revisionNo: row.revision_no as number,
  kind: row.kind as RevisionKind,
  revisedOn: row.revised_on as string,
  sender: text(row.sender) as Side | null,
  summary: text(row.summary),
  file: refOf(row.file_type, row.file_id),
  currency: row.currency as string,
  startsOn: text(row.starts_on),
  endsOn: text(row.ends_on),
  amount: whole(row.amount),
  increasePct2: whole(row.increase_pct2),
  previousStartsOn: text(row.previous_starts_on),
  previousEndsOn: text(row.previous_ends_on),
  previousAmount: whole(row.previous_amount),
  previousNoticeDays: whole(row.previous_notice_days),
  previousStatus: text(row.previous_status) as ContractStatus | null,
});

const toScopeLine = (row: Row): ScopeLine => ({
  id: row.id as ScopeLineId,
  ...meta(row),
  contractId: row.contract_id as ContractId,
  subject: refOf(row.subject_type, row.subject_id) as Subject,
  serviceCode: row.service_code as string,
  description: text(row.description),
  frequencyRule: ruleOf(row.frequency_rule),
  quantity: whole(row.quantity),
  unitPrice: whole(row.unit_price),
  note: text(row.note),
});

const toVisit = (row: Row): Visit => ({
  id: row.id as VisitId,
  ...meta(row),
  contractId: row.contract_id as ContractId,
  scopeLineId: row.scope_line_id as ScopeLineId,
  occurrenceKey: row.occurrence_key as string,
  plannedOn: row.planned_on as string,
  dueOn: row.due_on as string,
  holiday: row.holiday === 1,
  status: row.status as VisitStatus,
  doneOn: text(row.done_on),
  workOrder: refOf(row.work_order_type, row.work_order_id),
  reason: text(row.reason),
});

const toObligation = (row: Row, asOf: string): Obligation => {
  const status = row.status as ObligationStatus;
  const dueOn = row.due_on as string;
  return {
    id: row.id as ObligationId,
    ...meta(row),
    contractId: row.contract_id as ContractId,
    kind: row.kind as ObligationKind,
    party: row.party as Side,
    title: row.title as string,
    dueOn,
    recurrenceRule: ruleOf(row.recurrence_rule),
    responsibleUserId: text(row.responsible_user_id),
    status,
    state: obligationState(status, dueOn, asOf),
    doneOn: text(row.done_on),
    cancelReason: text(row.cancel_reason),
    evidence: refOf(row.evidence_type, row.evidence_id),
    task: refOf(row.task_type, row.task_id),
    previousId: text(row.previous_id) as ObligationId | null,
    note: text(row.note),
  };
};

export { toContract, toObligation, toRevision, toScopeLine, toVisit };
