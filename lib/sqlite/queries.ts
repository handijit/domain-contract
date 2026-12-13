import type { Row } from "@handijitcom/data";
import { addDays } from "@handijitcom/date";

import {
  CALENDAR_KINDS,
  checker,
  fieldsOf,
  fillText,
  PREPARATION_STATUSES,
} from "@handijitcom/domain-contract";
import type {
  CalendarItem,
  CalendarKind,
  Contract,
  ContractId,
  ContractService,
  Coverage,
  CoverageReason,
  ObligationId,
} from "@handijitcom/domain-contract";

import type { Context } from "./context";
import { toScopeLine } from "./rows";

/**
 * Whether a customer's work is covered by a contract in force on a day (kapsam dışı uyarısı):
 * a contract of the account whose term covers the day, a scope line of it for the subject, and
 * one for the service. Covered or not, the answer carries the contract's out-of-scope note.
 */
const createCoverage =
  (context: Context): ContractService["coverage"] =>
  (query) => {
    const { all, texts, invalid } = context;
    const q = fieldsOf(query);
    const c = checker(texts);
    const accountId = c.id("accountId", q.accountId);
    const subject = c.ref("subject", q.subject);
    const serviceCode = c.text("serviceCode", q.serviceCode, { max: 60 });
    const day = c.date("on", q.on);
    invalid(c.errors);
    const on = day ?? context.today();
    const candidates = context
      .readContracts(
        all(
          `SELECT * FROM contract_contract
            WHERE deleted_at IS NULL AND status = 'active' AND starts_on <= ?
              AND account_id = ?
            ORDER BY starts_on, id`,
          on,
          accountId as string
        ),
        on
      )
      .filter((each) => each.effective.endsOn >= on);
    const byId = new Map(candidates.map((each) => [each.id as string, each]));
    const lines = all(
      `SELECT * FROM contract_scope_line
        WHERE deleted_at IS NULL AND contract_id IN (SELECT value FROM json_each(?))
        ORDER BY created_at, id`,
      JSON.stringify([...byId.keys()])
    );
    const pool =
      subject === null
        ? lines
        : lines.filter(
            (line) =>
              line.subject_type === subject.type &&
              line.subject_id === subject.id
          );
    const hits =
      serviceCode === null
        ? pool
        : pool.filter((line) => line.service_code === serviceCode);
    const contractOf = (line: Row): Contract =>
      byId.get(line.contract_id as string) as Contract;
    const first = candidates[0] as Contract;
    const warnings: Readonly<Record<CoverageReason, string | null>> = {
      covered: null,
      no_contract: texts.coverage.noContract,
      not_in_scope: texts.coverage.notInScope,
      service_not_in_scope: fillText(texts.coverage.serviceNotInScope, {
        serviceCode: serviceCode ?? "",
      }),
    };
    const answer = (
      reason: CoverageReason,
      contract: Contract | null,
      line: Row | null
    ): Coverage => ({
      covered: reason === "covered",
      reason,
      contract,
      line: line === null ? null : toScopeLine(line),
      warning: warnings[reason],
      outOfScopeNote: contract?.outOfScopeNote ?? null,
    });
    if (candidates.length === 0) return answer("no_contract", null, null);
    if (subject !== null && pool.length === 0)
      return answer("not_in_scope", first, null);
    if (serviceCode !== null && hits.length === 0) {
      const [line] = pool;
      return answer(
        "service_not_in_scope",
        line === undefined ? first : contractOf(line),
        null
      );
    }
    const [line] = hits;
    return answer(
      "covered",
      line === undefined ? first : contractOf(line),
      line ?? null
    );
  };

/**
 * The dates of contracts being prepared or in force over a span: the end and the last notice
 * day in force, the renewal (the day after the end, for a contract that renews), and the last
 * days of open obligations.
 */
const createCalendar =
  (context: Context): ContractService["calendar"] =>
  (query) => {
    const { all, texts, invalid } = context;
    const q = fieldsOf(query);
    const c = checker(texts);
    const from = c.date("from", q.from, { required: true });
    const to = c.date("to", q.to, { required: true });
    const contractId = c.id("contractId", q.contractId, { required: false });
    if (from !== null && to !== null && to < from)
      c.note("to", texts.fields.endBeforeStart);
    let kinds: readonly CalendarKind[] = CALENDAR_KINDS;
    if (q.kinds !== undefined) {
      const list: unknown[] = Array.isArray(q.kinds) ? q.kinds : [null];
      kinds = list.map(
        (each) => c.choice("kinds", each, CALENDAR_KINDS) as CalendarKind
      );
    }
    invalid(c.errors);
    const start = from as string;
    const end = to as string;
    const items: CalendarItem[] = [];
    const push = (
      on: string | null,
      kind: CalendarKind,
      contract: string,
      obligationId: string | null
    ): void => {
      if (on === null || on < start || on > end || !kinds.includes(kind))
        return;
      items.push({
        on,
        kind,
        contractId: contract as ContractId,
        obligationId: obligationId as ObligationId | null,
      });
    };
    const contracts = context.readContracts(
      all(
        `SELECT * FROM contract_contract
          WHERE deleted_at IS NULL AND (?1 IS NULL OR id = ?1)
            AND status IN (SELECT value FROM json_each(?2))
          ORDER BY id`,
        contractId,
        JSON.stringify([...PREPARATION_STATUSES, "active"])
      ),
      end
    );
    for (const contract of contracts) {
      const { endsOn, lastNoticeOn } = contract.effective;
      push(endsOn, "end", contract.id, null);
      push(lastNoticeOn, "notice", contract.id, null);
      if (contract.renewalType !== "none")
        push(addDays(endsOn, 1), "renewal", contract.id, null);
    }
    for (const row of all(
      `SELECT o.id, o.contract_id, o.due_on FROM contract_obligation o
         JOIN contract_contract c ON c.id = o.contract_id
        WHERE o.deleted_at IS NULL AND c.deleted_at IS NULL AND o.status = 'open'
          AND o.due_on >= ?1 AND o.due_on <= ?2 AND (?3 IS NULL OR o.contract_id = ?3)
        ORDER BY o.due_on, o.id`,
      start,
      end,
      contractId
    ))
      push(
        row.due_on as string,
        "obligation",
        row.contract_id as string,
        row.id as string
      );
    return items.sort((a, b) => a.on.localeCompare(b.on));
  };

export { createCalendar, createCoverage };
