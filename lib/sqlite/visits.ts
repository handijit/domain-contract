import type { SqlValue } from "@handijitcom/data/sqlite";
import { occurrencesBetween, ruleFromJson } from "@handijitcom/recurrence";
import type { CalendarRule } from "@handijitcom/recurrence";

import {
  fieldsOf,
  holidayFlag,
  horizonEnd,
  validateGenerateInput,
} from "@handijitcom/domain-contract";
import type {
  Visit,
  VisitsApi,
  VisitStatus,
} from "@handijitcom/domain-contract";

import type { Context } from "./context";
import { toVisit } from "./rows";

/**
 * The visits of the scope lines: generated from each line's rule over the horizon (90 days),
 * once per occurrence, within the term of a contract in force (a visit the service cancelled
 * when the contract closed or a renewal was undone is planned again when a renewal brings the
 * term back); then linked to a work order, done, missed or cancelled.
 */
const createVisits = (context: Context): VisitsApi => {
  const { stores, all, get, fail, invalid, tx, texts, live, day, today } =
    context;

  /** Moves a visit from one of `from` to a new status, or `visitStatus`. */
  const move = (
    id: string,
    from: readonly VisitStatus[],
    patch: Readonly<Record<string, unknown>>
  ): Visit =>
    tx(() => {
      const row = live("visit", id);
      if (!from.includes(row.status as VisitStatus))
        fail(
          "visitStatus",
          { status: texts.visitStatuses[row.status as VisitStatus] },
          { details: { status: row.status as string } }
        );
      return toVisit(stores.visit.update(id, row.version as number, patch));
    });

  const generate: VisitsApi["generate"] = (input = {}) =>
    tx(() => {
      const { value, errors } = validateGenerateInput(texts, input);
      invalid(errors);
      const from = value.from ?? today();
      const to = horizonEnd(from, value.days);
      const contractId = value.contractId;
      if (contractId !== null) live("contract", contractId);
      const contracts = all(
        `SELECT id, starts_on, ends_on FROM contract_contract
          WHERE deleted_at IS NULL AND status = 'active' AND (?1 IS NULL OR id = ?1)
          ORDER BY id`,
        contractId
      );
      const created: Visit[] = [];
      let existing = 0;
      for (const contract of contracts) {
        const startsOn = contract.starts_on as string;
        const endsOn = contract.ends_on as string;
        const first = from > startsOn ? from : startsOn;
        const last = to < endsOn ? to : endsOn;
        if (last < first) continue;
        const lines = all(
          `SELECT id, frequency_rule FROM contract_scope_line
            WHERE contract_id = ? AND deleted_at IS NULL AND frequency_rule IS NOT NULL
            ORDER BY created_at, id`,
          contract.id as string
        );
        for (const line of lines) {
          const rule = ruleFromJson(
            line.frequency_rule as string
          ) as CalendarRule;
          for (const occurrence of occurrencesBetween(rule, first, last, {
            timeZone: context.timeZone,
          })) {
            const key = `${line.id as string}:${occurrence.key}`;
            const found = get(
              `SELECT id, version, status, cancel_cause, work_order_id FROM contract_visit
                WHERE visit_key = ? AND deleted_at IS NULL`,
              key
            );
            const holiday = holidayFlag(occurrence.planned, occurrence.date);
            // A visit the service cancelled for its contract (closed, its renewal undone) that
            // no work order took is planned again now that a term in force reaches it; one
            // cancelled by hand, or with its work order, stays as it is.
            if (
              found?.status === "cancelled" &&
              found.cancel_cause !== null &&
              found.work_order_id === null
            ) {
              created.push(
                toVisit(
                  stores.visit.update(
                    found.id as string,
                    found.version as number,
                    {
                      planned_on: occurrence.planned,
                      due_on: occurrence.date,
                      holiday,
                      status: "planned",
                      reason: null,
                      cancel_cause: null,
                    }
                  )
                )
              );
              continue;
            }
            if (found !== undefined) {
              existing += 1;
              continue;
            }
            created.push(
              toVisit(
                stores.visit.insert({
                  contract_id: contract.id,
                  scope_line_id: line.id,
                  occurrence_key: occurrence.key,
                  visit_key: key,
                  planned_on: occurrence.planned,
                  due_on: occurrence.date,
                  holiday,
                  status: "planned",
                  done_on: null,
                  work_order_type: null,
                  work_order_id: null,
                  reason: null,
                  cancel_cause: null,
                })
              )
            );
          }
        }
      }
      return { from, to, created, existing };
    });

  const list: VisitsApi["list"] = (query = {}) => {
    const q = fieldsOf(query);
    const where = ["deleted_at IS NULL"];
    const params: SqlValue[] = [];
    const add = (condition: string, value: unknown): void => {
      if (typeof value !== "string") return;
      where.push(condition);
      params.push(value);
    };
    add("contract_id = ?", q.contractId);
    add("scope_line_id = ?", q.scopeLineId);
    add("status = ?", q.status);
    add("due_on >= ?", q.from);
    add("due_on <= ?", q.to);
    return all(
      `SELECT * FROM contract_visit WHERE ${where.join(" AND ")} ORDER BY due_on, id`,
      ...params
    ).map(toVisit);
  };

  return {
    generate,
    get: (id) => toVisit(live("visit", id)),
    list,
    linkWorkOrder: (id, workOrder) => {
      const ref = context.ref("workOrder", workOrder);
      return tx(() => {
        const row = live("visit", id);
        return toVisit(
          stores.visit.update(id, row.version as number, {
            work_order_type: ref.type,
            work_order_id: ref.id,
          })
        );
      });
    },
    complete: (id, input = {}) => {
      const on = day("on", fieldsOf(input).on);
      return move(id, ["planned", "missed"], {
        status: "done",
        done_on: on,
        reason: null,
      });
    },
    miss: (id, input = {}) =>
      move(id, ["planned"], {
        status: "missed",
        reason: context.note("reason", fieldsOf(input).reason),
      }),
    cancel: (id, input) =>
      move(id, ["planned"], {
        status: "cancelled",
        reason: context.reason("reason", fieldsOf(input).reason),
        cancel_cause: null,
      }),
  };
};

export { createVisits };
