import { isId } from "@handijitcom/data";
import type { JsonValue, Row } from "@handijitcom/data";
import { createStore, readCompany } from "@handijitcom/data/sqlite";
import type {
  DataContext,
  SqlStatement,
  SqlValue,
  Store,
} from "@handijitcom/data/sqlite";
import { instantToZonedTime } from "@handijitcom/date";

import {
  checker,
  contractError,
  hasErrors,
  mergeContractTexts,
} from "@handijitcom/domain-contract";
import type {
  Contract,
  ContractRefusal,
  ContractTextOverrides,
  ContractTexts,
  FieldErrors,
  Ref,
} from "@handijitcom/domain-contract";

import { toContract } from "./rows";
import { CONTRACT_TABLES } from "./tables";

/** Options of `createContractService`. */
type ContractServiceOptions = {
  /**
   * The company's IANA time zone, where "today" is taken; default the file's company record
   * (`data_company.time_zone`), else `Europe/Istanbul`.
   */
  timeZone?: string;
  /** The program's words over `CONTRACT_TEXTS`. */
  texts?: ContractTextOverrides;
};

/**
 * Why the service cancelled a visit for its contract (`contract_visit.cancel_cause`): the
 * contract closed (ended, not renewed, terminated) or the renewal that reached it was undone.
 * A visit cancelled by hand or with its scope line has none.
 */
type VisitCancelCause = "contract_closed" | "renewal_undone";

/** The record stores of the module's synced tables. */
type Stores = Readonly<
  Record<Exclude<keyof typeof CONTRACT_TABLES, "schema">, Store>
>;

/** What the parts of the service share. */
type Context = {
  data: DataContext;
  texts: ContractTexts;
  /** The company's time zone. */
  timeZone: string;
  /** The company's today (`YYYY-MM-DD`). */
  today: () => string;
  get: <T = Row>(sql: string, ...params: SqlValue[]) => T | undefined;
  all: <T = Row>(sql: string, ...params: SqlValue[]) => T[];
  stores: Stores;
  tx: <T>(work: () => T) => T;
  fail: (
    reason: ContractRefusal,
    values?: Readonly<Record<string, string | number>>,
    options?: {
      fields?: FieldErrors;
      details?: Readonly<Record<string, JsonValue>>;
    }
  ) => never;
  /** Refuses with `INVALID` when a check found anything. */
  invalid: (errors: FieldErrors) => void;
  /** A live row of a table, or `NOT_FOUND` (named by one of the texts' records). */
  live: (table: keyof Stores, id: unknown) => Row;
  /** A live account of `domain-party`, or `accountNotFound`. */
  account: (id: string) => void;
  /** A day option: the company's today when left out, else a date or `INVALID`. */
  day: (field: string, value: unknown) => string;
  /** A required text (a reason), or `INVALID`. */
  reason: (field: string, value: unknown) => string;
  /** A reason nobody has to give: null for none; `INVALID` when it is no text or too long. */
  note: (field: string, value: unknown) => string | null;
  /** A required reference (a work order, a task), or `INVALID`. */
  ref: (field: string, value: unknown) => Ref;
  /** A contract row read on `asOf` with its renewals. */
  readContract: (row: Row, asOf: string) => Contract;
  /** Contract rows read on `asOf` with their renewals, in one pass. */
  readContracts: (rows: readonly Row[], asOf: string) => Contract[];
  /**
   * Cancels the planned visits of a contract (of one scope line, when given) due after a day,
   * with a reason. A cause (the contract closed, its renewal undone) marks the visits `generate`
   * plans again once a renewal brings the term back.
   */
  cancelPlannedVisits: (
    contractId: string,
    after: string,
    reason: string,
    options?: { scopeLineId?: string; cause?: VisitCancelCause }
  ) => void;
  /** The next revision number of a contract: one past its live revisions' largest. */
  nextRevisionNo: (contractId: string) => number;
};

/**
 * The shared part of the service over the host's data context: the record stores, the texts,
 * the company's today and the reads every part needs.
 */
const createContext = (
  data: DataContext,
  options: ContractServiceOptions
): Context => {
  const texts = mergeContractTexts(options.texts);
  const timeZone =
    options.timeZone ?? readCompany(data)?.time_zone ?? "Europe/Istanbul";
  // Prepared once per SQL text: the service's statements are a fixed set.
  const statements = new Map<string, SqlStatement>();
  const prepare = (sql: string): SqlStatement => {
    let statement = statements.get(sql);
    if (statement === undefined) {
      statement = data.db.prepare(sql);
      statements.set(sql, statement);
    }
    return statement;
  };
  const get = <T = Row>(sql: string, ...params: SqlValue[]): T | undefined =>
    prepare(sql).get(...params) as T | undefined;
  const all = <T = Row>(sql: string, ...params: SqlValue[]): T[] =>
    prepare(sql).all(...params) as T[];
  const store = (table: keyof Stores): Store =>
    createStore<Row>(data, CONTRACT_TABLES[table]);
  const stores: Stores = {
    contract: store("contract"),
    revision: store("revision"),
    scopeLine: store("scopeLine"),
    visit: store("visit"),
    obligation: store("obligation"),
  };
  const fail: Context["fail"] = (reason, values = {}, failOptions = {}) => {
    throw contractError(texts, reason, values, failOptions);
  };
  const invalid: Context["invalid"] = (errors) => {
    if (hasErrors(errors)) fail("invalid", {}, { fields: errors });
  };
  const today = (): string =>
    instantToZonedTime(Date.parse(data.now()), { timeZone }).date;
  const checked = <T>(work: (c: ReturnType<typeof checker>) => T): T => {
    const c = checker(texts);
    const value = work(c);
    invalid(c.errors);
    return value;
  };

  const readContracts: Context["readContracts"] = (rows, asOf) => {
    const ids = rows.map((row) => row.id as string);
    const renewals = new Map<string, Row[]>(ids.map((id) => [id, []]));
    for (const row of all(
      `SELECT * FROM contract_revision
        WHERE deleted_at IS NULL AND kind = 'renewal'
          AND contract_id IN (SELECT value FROM json_each(?))
        ORDER BY revision_no DESC, id DESC`,
      JSON.stringify(ids)
    ))
      (renewals.get(row.contract_id as string) as Row[]).push(row);
    return rows.map((row) =>
      toContract(row, renewals.get(row.id as string) as Row[], asOf)
    );
  };

  return {
    data,
    texts,
    timeZone,
    today,
    get,
    all,
    stores,
    tx: (work) => data.transaction(work),
    fail,
    invalid,
    live: (table, id) => {
      const row = isId(id) ? stores[table].get(id) : undefined;
      return (
        row ??
        fail(
          "notFound",
          { record: texts.records[table] },
          { details: { record: table } }
        )
      );
    },
    account: (id) => {
      if (
        get(
          "SELECT 1 AS found FROM party_account WHERE id = ? AND deleted_at IS NULL",
          id
        ) === undefined
      )
        fail(
          "accountNotFound",
          {},
          { fields: { accountId: texts.errors.accountNotFound } }
        );
    },
    day: (field, value) =>
      value === undefined
        ? today()
        : checked((c) => c.date(field, value, { required: true }) as string),
    reason: (field, value) =>
      checked((c) => c.text(field, value, { required: true }) as string),
    note: (field, value) => checked((c) => c.text(field, value)),
    ref: (field, value) =>
      checked((c) => c.ref(field, value, { required: true }) as Ref),
    readContract: (row, asOf) => readContracts([row], asOf)[0] as Contract,
    readContracts,
    cancelPlannedVisits: (contractId, after, reason, cancelOptions = {}) => {
      const scopeLineId = cancelOptions.scopeLineId ?? null;
      for (const row of all(
        `SELECT id, version FROM contract_visit
          WHERE contract_id = ?1 AND deleted_at IS NULL AND status = 'planned'
            AND due_on > ?2 AND (?3 IS NULL OR scope_line_id = ?3)
          ORDER BY due_on, id`,
        contractId,
        after,
        scopeLineId
      ))
        stores.visit.update(row.id as string, row.version as number, {
          status: "cancelled",
          reason,
          cancel_cause: cancelOptions.cause ?? null,
        });
    },
    nextRevisionNo: (contractId) =>
      ((
        get(
          "SELECT MAX(revision_no) AS n FROM contract_revision WHERE contract_id = ? AND deleted_at IS NULL",
          contractId
        ) as { n: number | null }
      ).n ?? 0) + 1,
  };
};

export { createContext };
export type { Context, ContractServiceOptions, VisitCancelCause };
