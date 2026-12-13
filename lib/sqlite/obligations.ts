import type { SqlValue } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import {
  nextOccurrence,
  ruleFromJson,
  ruleToJson,
} from "@handijitcom/recurrence";
import type { CalendarRule } from "@handijitcom/recurrence";

import {
  fieldsOf,
  validateObligationInput,
} from "@handijitcom/domain-contract";
import type {
  ObligationsApi,
  ObligationStatus,
} from "@handijitcom/domain-contract";

import type { Context } from "./context";
import { toObligation } from "./rows";

/** The `state` filter of a list, as SQL over `status`, `due_on` and the day it is read for. */
const STATE_SQL: Readonly<Record<string, string>> = Object.freeze({
  open: "status = 'open' AND due_on >= ?",
  overdue: "status = 'open' AND due_on < ?",
  done: "status = 'done' AND ? IS NOT NULL",
  cancelled: "status = 'cancelled' AND ? IS NOT NULL",
});

/**
 * A contract's obligations (yükümlülük): what one side owes by a day, its follow-up task and
 * evidence; a recurring one opens its next occurrence when completed, within the term in force.
 * Renewals are obligations of kind `renewal` (`contracts.scanRenewals`).
 */
const createObligations = (context: Context): ObligationsApi => {
  const { stores, all, fail, invalid, tx, texts, live, day, today } = context;

  /** A live open obligation, or `obligationStatus`. */
  const open = (id: string) => {
    const row = live("obligation", id);
    if (row.status !== "open")
      fail(
        "obligationStatus",
        { status: texts.obligationStates[row.status as ObligationStatus] },
        { details: { status: row.status as string } }
      );
    return row;
  };

  const save: ObligationsApi["save"] = (input) =>
    tx(() => {
      const { value, errors } = validateObligationInput(texts, input);
      invalid(errors);
      const contract = live("contract", value.contractId);
      const contractId = contract.id as string;
      const current = value.id === null ? undefined : open(value.id);
      if (current !== undefined && current.contract_id !== contractId)
        invalid({ contractId: texts.fields.invalidValue });
      const patch = {
        contract_id: contractId,
        kind: value.kind,
        party: value.party,
        title: value.title,
        due_on: value.dueOn,
        recurrence_rule:
          value.recurrenceRule === null
            ? null
            : ruleToJson(value.recurrenceRule),
        responsible_user_id: value.responsibleUserId,
        note: value.note,
      };
      const row =
        current === undefined
          ? stores.obligation.insert({
              ...patch,
              status: "open",
              done_on: null,
              cancel_reason: null,
              evidence_type: null,
              evidence_id: null,
              task_type: null,
              task_id: null,
              previous_id: null,
              obligation_key: null,
            })
          : stores.obligation.update(
              current.id as string,
              value.version as number,
              patch
            );
      return toObligation(row, today());
    });

  const complete: ObligationsApi["complete"] = (id, input = {}) => {
    const x = fieldsOf(input);
    const on = day("on", x.on);
    const evidence =
      x.evidence === undefined || x.evidence === null
        ? null
        : context.ref("evidence", x.evidence);
    return tx(() => {
      const row = open(id);
      const done = stores.obligation.update(id, row.version as number, {
        status: "done",
        done_on: on,
        evidence_type: evidence?.type ?? null,
        evidence_id: evidence?.id ?? null,
      });
      const asOf = today();
      if (row.recurrence_rule === null)
        return { obligation: toObligation(done, asOf), next: null };
      // The next occurrence after this one's last day, if the term in force reaches it.
      const rule = ruleFromJson(row.recurrence_rule as string) as CalendarRule;
      const occurrence = nextOccurrence(
        rule,
        addDays(row.due_on as string, 1),
        {
          timeZone: context.timeZone,
        }
      );
      if (
        occurrence === null ||
        occurrence.date >
          context.readContract(
            live("contract", row.contract_id),
            occurrence.date
          ).effective.endsOn
      )
        return { obligation: toObligation(done, asOf), next: null };
      const next = stores.obligation.insert({
        contract_id: row.contract_id,
        kind: row.kind,
        party: row.party,
        title: row.title,
        due_on: occurrence.date,
        recurrence_rule: row.recurrence_rule,
        responsible_user_id: row.responsible_user_id,
        status: "open",
        done_on: null,
        cancel_reason: null,
        evidence_type: null,
        evidence_id: null,
        task_type: null,
        task_id: null,
        previous_id: id,
        obligation_key: `next:${id}`,
        note: row.note,
      });
      return {
        obligation: toObligation(done, asOf),
        next: toObligation(next, asOf),
      };
    });
  };

  const list: ObligationsApi["list"] = (query = {}) => {
    const q = fieldsOf(query);
    const asOf = day("asOf", q.asOf);
    const where = ["deleted_at IS NULL"];
    const params: SqlValue[] = [];
    const add = (condition: string, value: unknown): void => {
      if (typeof value !== "string") return;
      where.push(condition);
      params.push(value);
    };
    add("contract_id = ?", q.contractId);
    add("kind = ?", q.kind);
    add("responsible_user_id = ?", q.responsibleUserId);
    add("due_on >= ?", q.dueFrom);
    add("due_on <= ?", q.dueTo);
    const state =
      typeof q.state === "string" && Object.hasOwn(STATE_SQL, q.state)
        ? STATE_SQL[q.state]
        : undefined;
    if (state !== undefined) {
      where.push(state);
      params.push(asOf);
    }
    return all(
      `SELECT * FROM contract_obligation WHERE ${where.join(" AND ")} ORDER BY due_on, id`,
      ...params
    ).map((row) => toObligation(row, asOf));
  };

  return {
    save,
    get: (id, options = {}) =>
      toObligation(live("obligation", id), day("asOf", fieldsOf(options).asOf)),
    list,
    complete,
    cancel: (id, input) => {
      const reason = context.reason("reason", fieldsOf(input).reason);
      return tx(() => {
        const row = open(id);
        return toObligation(
          stores.obligation.update(id, row.version as number, {
            status: "cancelled",
            cancel_reason: reason,
          }),
          today()
        );
      });
    },
    linkTask: (id, task) => {
      const ref = context.ref("task", task);
      return tx(() => {
        const row = live("obligation", id);
        return toObligation(
          stores.obligation.update(id, row.version as number, {
            task_type: ref.type,
            task_id: ref.id,
          }),
          today()
        );
      });
    },
  };
};

export { createObligations };
