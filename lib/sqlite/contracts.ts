import { searchWords, uniqueKey } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import type { SqlValue } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";

import {
  canMoveTo,
  checker,
  CONTRACT_RECORD_TYPES,
  CONTRACT_STATUSES,
  DEFAULT_EXPIRY_THRESHOLDS,
  expiryThreshold,
  fieldsOf,
  fillText,
  isPreparation,
  MAX_DAYS,
  renewalAmount,
  renewalTaskDay,
  validateContractInput,
  validateRenewInput,
} from "@handijitcom/domain-contract";
import type {
  Contract,
  ContractsApi,
  ContractStatus,
  FieldErrors,
  Obligation,
} from "@handijitcom/domain-contract";

import type { Context } from "./context";
import { toObligation, toRevision } from "./rows";

/** The words of a search, folded as the `search` column is; none for anything but text. */
const searchWordsOf = (value: unknown): string[] =>
  typeof value === "string" ? searchWords(value, 8) : [];

/** Conditions on contract rows shared by the list and the expiry calendar. */
const contractFilters = (
  q: Record<string, unknown>
): { where: string[]; params: SqlValue[] } => {
  const where = ["deleted_at IS NULL"];
  const params: SqlValue[] = [];
  const equal = (column: string, value: unknown): void => {
    if (typeof value !== "string") return;
    where.push(`${column} = ?`);
    params.push(value);
  };
  if (q.status !== undefined) {
    where.push("status IN (SELECT value FROM json_each(?))");
    params.push(JSON.stringify([q.status].flat()));
  }
  equal("kind", q.kind);
  equal("account_id", q.accountId);
  equal("responsible_user_id", q.responsibleUserId);
  for (const word of searchWordsOf(q.search)) {
    where.push("search LIKE ?");
    params.push(`%${word}%`);
  }
  return { where, params };
};

/** The contracts: their terms, statuses, renewals and the dates that follow from them. */
const createContracts = (context: Context): ContractsApi => {
  const { stores, all, get, fail, invalid, tx, texts, live, day, today } =
    context;
  const read = (row: Row): Contract => context.readContract(row, today());
  const statusName = (status: unknown): string =>
    texts.statuses[status as ContractStatus];
  /** A required `version` (the optimistic lock), or `INVALID`. */
  const versionOf = (value: unknown): number => {
    const c = checker(texts);
    const version = c.version("version", value, { required: true });
    invalid(c.errors);
    return version as number;
  };

  const save: ContractsApi["save"] = (input) =>
    tx(() => {
      const { value, errors } = validateContractInput(texts, input);
      invalid(errors);
      const current =
        value.id === null ? undefined : live("contract", value.id);
      if (
        current !== undefined &&
        value.status !== null &&
        value.status !== current.status
      )
        invalid({ status: texts.fields.statusLocked });
      context.account(value.accountId as string);
      const key =
        value.contractNo === null ? null : uniqueKey(value.contractNo);
      if (
        key !== null &&
        get(
          "SELECT id FROM contract_contract WHERE contract_no_key = ? AND deleted_at IS NULL AND id <> ?",
          key,
          (current?.id as string | undefined) ?? ""
        ) !== undefined
      )
        fail(
          "contractNoTaken",
          { contractNo: value.contractNo as string },
          { fields: { contractNo: texts.errors.contractNoTaken } }
        );
      if (
        current !== undefined &&
        current.currency !== value.currency &&
        get(
          "SELECT id FROM contract_revision WHERE contract_id = ? AND deleted_at IS NULL",
          current.id as string
        ) !== undefined
      )
        fail("currencyLocked");
      // After a renewal the start is the first one and the end the latest term's: the latest
      // term's own start stays, and neither may cross it.
      const renewed =
        current !== undefined &&
        get(
          "SELECT id FROM contract_revision WHERE contract_id = ? AND kind = 'renewal' AND deleted_at IS NULL",
          current.id as string
        ) !== undefined;
      const termStartsOn = renewed
        ? (current.term_starts_on as string)
        : (value.startsOn as string);
      if (renewed) {
        const fields: FieldErrors = {};
        if ((value.startsOn as string) > termStartsOn)
          fields.startsOn = fillText(texts.fields.afterTerm, {
            startsOn: termStartsOn,
          });
        if ((value.endsOn as string) < termStartsOn)
          fields.endsOn = texts.fields.endBeforeStart;
        invalid(fields);
      }
      const patch = {
        contract_no: value.contractNo,
        contract_no_key: key,
        title: value.title,
        kind: value.kind,
        account_id: value.accountId,
        responsible_user_id: value.responsibleUserId,
        currency: value.currency,
        amount: value.amount,
        payment_terms: value.paymentTerms,
        starts_on: value.startsOn,
        term_starts_on: termStartsOn,
        ends_on: value.endsOn,
        renewal_type: value.renewalType,
        notice_days: value.noticeDays,
        renewal_task_days: value.renewalTaskDays,
        increase_pct2: value.increasePct2,
        scope_note: value.scopeNote,
        out_of_scope_note: value.outOfScopeNote,
        note: value.note,
      };
      if (current === undefined)
        return read(
          stores.contract.insert({ ...patch, status: value.status ?? "draft" })
        );
      return read(
        stores.contract.update(
          current.id as string,
          value.version as number,
          patch
        )
      );
    });

  const setStatus: ContractsApi["setStatus"] = (id, input) =>
    tx(() => {
      const row = live("contract", id);
      const x = fieldsOf(input);
      const c = checker(texts);
      const status = c.choice("status", x.status, CONTRACT_STATUSES);
      const on = c.date("on", x.on);
      const reason = c.text("reason", x.reason);
      const lostTo = c.text("lostTo", x.lostTo, { max: 200 });
      const version = c.version("version", x.version, { required: true });
      if (status === "not_renewed" && reason === null)
        c.note("reason", texts.fields.required);
      if (status === "not_renewed" && lostTo === null)
        c.note("lostTo", texts.fields.required);
      invalid(c.errors);
      const from = row.status as ContractStatus;
      const to = status as ContractStatus;
      if (!canMoveTo(from, to))
        fail(
          "statusFlow",
          { from: statusName(from), to: statusName(to) },
          { details: { from, to } }
        );
      const terminatedOn = on ?? today();
      const patch: Record<string, unknown> = { status: to };
      if (to === "terminated") {
        patch.terminated_on = terminatedOn;
        patch.termination_reason = reason;
      }
      if (to === "not_renewed") {
        patch.lost_reason = reason;
        patch.lost_to = lostTo;
      }
      const updated = stores.contract.update(id, version as number, patch);
      // A contract that stops stops its planned visits: a termination from its day, an end from
      // today, a lost renewal from the end of its latest term.
      const closedAfter: Partial<Record<ContractStatus, string>> = {
        terminated: terminatedOn,
        ended: today(),
        not_renewed: updated.ends_on as string,
      };
      const after = closedAfter[to];
      if (after !== undefined)
        context.cancelPlannedVisits(
          id,
          after,
          fillText(texts.cancelled.contractClosed, { status: statusName(to) }),
          { cause: "contract_closed" }
        );
      return read(updated);
    });

  const reopen: ContractsApi["reopen"] = (id, version) =>
    tx(() => {
      const row = live("contract", id);
      const checkedVersion = versionOf(version);
      if (row.status !== "terminated")
        fail(
          "notTerminated",
          { status: statusName(row.status) },
          { details: { status: row.status as string } }
        );
      const updated = stores.contract.update(id, checkedVersion, {
        status: "active",
        terminated_on: null,
        termination_reason: null,
      });
      // What the termination cancelled, unless its scope line went since.
      for (const visit of all(
        `SELECT v.id, v.version FROM contract_visit v
           JOIN contract_scope_line s ON s.id = v.scope_line_id AND s.deleted_at IS NULL
          WHERE v.contract_id = ? AND v.deleted_at IS NULL AND v.status = 'cancelled'
            AND v.cancel_cause = 'contract_closed' AND v.due_on > ?
          ORDER BY v.due_on, v.id`,
        id,
        row.terminated_on as string
      ))
        stores.visit.update(visit.id as string, visit.version as number, {
          status: "planned",
          reason: null,
          cancel_cause: null,
        });
      return read(updated);
    });

  const removeChildren = (contractId: string): void => {
    for (const table of [
      "visit",
      "obligation",
      "scopeLine",
      "revision",
    ] as const)
      for (const row of all(
        `SELECT id, version FROM ${stores[table].table.name}
          WHERE contract_id = ? AND deleted_at IS NULL ORDER BY id`,
        contractId
      ))
        stores[table].remove(row.id as string, row.version as number);
  };

  /** The open renewal obligations `scanRenewals` opened for a contract's ends. */
  const openRenewalObligations = (contractId: string): Row[] =>
    all(
      `SELECT id, version FROM contract_obligation
        WHERE contract_id = ?1 AND deleted_at IS NULL AND kind = 'renewal' AND status = 'open'
          AND substr(obligation_key, 1, length(?2)) = ?2
        ORDER BY due_on, id`,
      contractId,
      `renewal:${contractId}:`
    );

  const renew: ContractsApi["renew"] = (id, input) =>
    tx(() => {
      const row = live("contract", id);
      const { value, errors } = validateRenewInput(texts, input);
      invalid(errors);
      if (row.status !== "active" && row.status !== "ended")
        fail(
          "renewalStatus",
          { status: statusName(row.status) },
          { details: { status: row.status as string } }
        );
      const termStartsOn = row.term_starts_on as string;
      const startsOn = value.startsOn ?? addDays(row.ends_on as string, 1);
      const endsOn = value.endsOn as string;
      if (startsOn < termStartsOn)
        invalid({
          startsOn: fillText(texts.fields.beforeStart, {
            startsOn: termStartsOn,
          }),
        });
      if (endsOn < startsOn) invalid({ endsOn: texts.fields.endBeforeStart });
      const increase =
        value.increasePct2 ?? (row.increase_pct2 as number | null);
      const amount =
        value.amount ??
        (row.amount === null
          ? null
          : renewalAmount(row.amount as number, increase ?? 0));
      const revisionNo = context.nextRevisionNo(id);
      const revision = stores.revision.insert({
        contract_id: id,
        revision_no: revisionNo,
        revision_key: `${id}:${String(revisionNo)}`,
        kind: "renewal",
        revised_on: value.revisedOn ?? today(),
        sender: null,
        summary: value.summary,
        file_type: value.file?.type ?? null,
        file_id: value.file?.id ?? null,
        currency: row.currency,
        starts_on: startsOn,
        ends_on: endsOn,
        amount,
        increase_pct2: value.amount === null ? increase : value.increasePct2,
        previous_starts_on: row.term_starts_on,
        previous_ends_on: row.ends_on,
        previous_amount: row.amount,
        previous_notice_days: row.notice_days,
        previous_status: row.status,
      });
      stores.contract.update(id, row.version as number, {
        term_starts_on: startsOn,
        ends_on: endsOn,
        amount,
        status: "active",
      });
      // The renewal is what the open renewal obligations of the ends before it asked for: they
      // are done on the renewal's day, the revision their evidence.
      for (const obligation of openRenewalObligations(id))
        stores.obligation.update(
          obligation.id as string,
          obligation.version as number,
          {
            status: "done",
            done_on: revision.revised_on,
            evidence_type: CONTRACT_RECORD_TYPES.revision,
            evidence_id: revision.id,
          }
        );
      return toRevision(revision);
    });

  const undoRenewal: ContractsApi["undoRenewal"] = (revisionId) =>
    tx(() => {
      const revision = live("revision", revisionId);
      const contractId = revision.contract_id as string;
      const latest = get(
        `SELECT id FROM contract_revision
          WHERE contract_id = ? AND kind = 'renewal' AND deleted_at IS NULL
          ORDER BY revision_no DESC, id DESC LIMIT 1`,
        contractId
      );
      if (latest?.id !== revision.id) return fail("notLatestRenewal");
      const row = live("contract", contractId);
      stores.revision.remove(revisionId, revision.version as number);
      const restored = stores.contract.update(
        contractId,
        row.version as number,
        {
          term_starts_on: revision.previous_starts_on,
          ends_on: revision.previous_ends_on,
          amount: revision.previous_amount,
          notice_days: revision.previous_notice_days,
          status: revision.previous_status,
        }
      );
      context.cancelPlannedVisits(
        contractId,
        restored.ends_on as string,
        texts.revisionKinds.renewal,
        { cause: "renewal_undone" }
      );
      // The end undone takes its open renewal obligation with it (its key would hold a later
      // renewal to the same end); the ones the renewal completed are open again.
      const undone = get(
        `SELECT id, version FROM contract_obligation
          WHERE obligation_key = ? AND deleted_at IS NULL AND status = 'open'`,
        `renewal:${contractId}:${revision.ends_on as string}`
      );
      if (undone !== undefined)
        stores.obligation.remove(undone.id as string, undone.version as number);
      for (const obligation of all(
        `SELECT id, version FROM contract_obligation
          WHERE contract_id = ? AND deleted_at IS NULL AND kind = 'renewal'
            AND status = 'done' AND evidence_type = ? AND evidence_id = ?
          ORDER BY due_on, id`,
        contractId,
        CONTRACT_RECORD_TYPES.revision,
        revisionId
      ))
        stores.obligation.update(
          obligation.id as string,
          obligation.version as number,
          {
            status: "open",
            done_on: null,
            evidence_type: null,
            evidence_id: null,
          }
        );
      return read(restored);
    });

  const expiring: ContractsApi["expiring"] = (query = {}) => {
    const q = fieldsOf(query);
    const asOf = day("asOf", q.asOf);
    let thresholds = DEFAULT_EXPIRY_THRESHOLDS;
    if (q.thresholds !== undefined) {
      const c = checker(texts);
      const list = Array.isArray(q.thresholds)
        ? (q.thresholds as unknown[])
        : [];
      if (list.length === 0) c.note("thresholds", texts.fields.invalidList);
      thresholds = list.map(
        (each) =>
          c.whole("thresholds", each, { min: 1, max: MAX_DAYS }) as number
      );
      invalid(c.errors);
    }
    const { where, params } = contractFilters({
      kind: q.kind,
      accountId: q.accountId,
    });
    const rows = all(
      `SELECT * FROM contract_contract WHERE ${where.join(" AND ")}
        AND status = 'active' ORDER BY id`,
      ...params
    );
    return context
      .readContracts(rows, asOf)
      .flatMap((contract) => {
        const days = contract.remainingDays;
        const threshold = expiryThreshold(days, thresholds);
        return threshold === null
          ? []
          : [{ contract, remainingDays: days, threshold }];
      })
      .sort((a, b) => a.remainingDays - b.remainingDays);
  };

  const scanRenewals: ContractsApi["scanRenewals"] = (asOf) =>
    tx(() => {
      const on = day("asOf", asOf);
      const created: Obligation[] = [];
      const existing: Obligation[] = [];
      for (const contract of all(
        `SELECT id, ends_on, renewal_task_days, responsible_user_id FROM contract_contract
          WHERE deleted_at IS NULL AND status = 'active'
          ORDER BY id`
      )) {
        const end = contract.ends_on as string;
        if (renewalTaskDay(end, contract.renewal_task_days as number) > on)
          continue;
        const key = `renewal:${contract.id as string}:${end}`;
        const found = get(
          "SELECT * FROM contract_obligation WHERE obligation_key = ? AND deleted_at IS NULL",
          key
        );
        if (found !== undefined) {
          existing.push(toObligation(found, on));
          continue;
        }
        const obligation = stores.obligation.insert({
          contract_id: contract.id,
          kind: "renewal",
          party: "us",
          title: texts.tasks.renewal,
          due_on: end,
          recurrence_rule: null,
          responsible_user_id: contract.responsible_user_id,
          status: "open",
          done_on: null,
          cancel_reason: null,
          evidence_type: null,
          evidence_id: null,
          task_type: null,
          task_id: null,
          previous_id: null,
          obligation_key: key,
          note: null,
        });
        created.push(toObligation(obligation, on));
      }
      return { created, existing };
    });

  return {
    save,
    get: (id, options = {}) =>
      context.readContract(
        live("contract", id),
        day("asOf", fieldsOf(options).asOf)
      ),
    list: (query = {}) => {
      const q = fieldsOf(query);
      const asOf = day("asOf", q.asOf);
      const { where, params } = contractFilters(q);
      return context.readContracts(
        all(
          `SELECT * FROM contract_contract WHERE ${where.join(" AND ")}
            ORDER BY starts_on, id`,
          ...params
        ),
        asOf
      );
    },
    setStatus,
    reopen,
    markLost: (id, input) =>
      setStatus(id, { ...fieldsOf(input), status: "not_renewed" } as Parameters<
        typeof setStatus
      >[1]),
    remove: (id, version) =>
      tx(() => {
        const row = live("contract", id);
        const checkedVersion = versionOf(version);
        if (!isPreparation(row.status as ContractStatus))
          fail(
            "contractInForce",
            { status: statusName(row.status) },
            { details: { status: row.status as string } }
          );
        removeChildren(id);
        stores.contract.remove(id, checkedVersion);
      }),
    renew,
    undoRenewal,
    expiring,
    scanRenewals,
  };
};

export { createContracts };
