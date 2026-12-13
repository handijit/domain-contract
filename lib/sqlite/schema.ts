import {
  COMMON_COLUMNS_SQL,
  migrateModule,
  moduleSchemaVersion,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import type {
  ModuleStep,
  SqlConnection,
  Transaction,
} from "@handijitcom/data/sqlite";

import { CONTRACT_TABLES } from "./tables";

const DATE_CHECK = (column: string): string =>
  `CHECK (${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')`;
const CURRENCY_CHECK = "CHECK (length(currency) BETWEEN 3 AND 8)";
const SIDE_CHECK = (column: string): string =>
  `CHECK (${column} IN ('us', 'counterparty'))`;

/**
 * The module's tables (declared in `CONTRACT_TABLES`), in one step: the first version.
 *
 * - Every table is a main table with the common columns: a UUIDv7 `id`, `version`, ISO 8601
 *   `created_at` and `updated_at`, and `deleted_at`.
 * - A contract's number is unique among live contracts by its folded key (`contract_no_key`,
 *   data's `uniqueKey`), never `COLLATE NOCASE`; a revision's number within its contract, a
 *   visit's occurrence within its scope line and an obligation's key are unique among live rows
 *   and declared business keys, so two files that wrote the same one offline meet as a recorded
 *   conflict, never as a failed constraint.
 * - The customer is `domain-party`'s `party_account` by foreign key (the dependency's direction,
 *   ORTAK §2); a covered location (`party.location`) or object (`asset.object`), a file, a task
 *   and a work order are polymorphic references (`<role>_type` + `<role>_id`).
 * - Money is an integer in the currency's minor unit with its `currency` beside it (a revision
 *   keeps the contract's); an increase is `Pct2`, a quantity `Qty4`, a unit price `Price4`. No
 *   column is derived: the term in force, the last notice day and the days left are read with a
 *   contract, never stored.
 * - A contract's own columns are its latest term (`term_starts_on` to `ends_on`, its amount and
 *   notice period; `starts_on` is the day it first came into force); a renewal revision keeps
 *   the term it replaced, so the term of any day is read back from the revisions.
 * - A visit's `cancel_cause` is set when the service cancels its planned visits for the contract
 *   (`contract_closed`, `renewal_undone`): a renewal that brings the term back plans the same
 *   occurrence again instead of finding its key taken.
 * - Columns a sync merges field by field (a status and its reason, a visit's outcome) carry no
 *   check across each other, so a merged row is never refused.
 */
const CONTRACT_SCHEMA_SQL = `
CREATE TABLE contract_contract (
  ${COMMON_COLUMNS_SQL},
  contract_no TEXT,
  contract_no_key TEXT,
  title TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('maintenance', 'corporate', 'safekeeping')),
  account_id TEXT NOT NULL REFERENCES party_account (id),
  responsible_user_id TEXT,
  currency TEXT NOT NULL ${CURRENCY_CHECK},
  amount INTEGER CHECK (amount IS NULL OR amount >= 0),
  payment_terms TEXT,
  starts_on TEXT NOT NULL ${DATE_CHECK("starts_on")},
  term_starts_on TEXT NOT NULL ${DATE_CHECK("term_starts_on")},
  ends_on TEXT NOT NULL ${DATE_CHECK("ends_on")},
  renewal_type TEXT NOT NULL CHECK (renewal_type IN ('automatic', 'notice', 'none')),
  notice_days INTEGER CHECK (notice_days IS NULL OR notice_days >= 0),
  renewal_task_days INTEGER NOT NULL CHECK (renewal_task_days >= 0),
  increase_pct2 INTEGER,
  scope_note TEXT,
  out_of_scope_note TEXT,
  status TEXT NOT NULL CHECK (status IN ('draft', 'negotiation', 'approval', 'signing',
    'active', 'ended', 'terminated', 'not_renewed')),
  terminated_on TEXT ${DATE_CHECK("terminated_on")},
  termination_reason TEXT,
  lost_reason TEXT,
  lost_to TEXT,
  note TEXT,
  ${SEARCH_COLUMN_SQL},
  CHECK (ends_on >= starts_on),
  CHECK ((contract_no IS NULL) = (contract_no_key IS NULL))
);
CREATE UNIQUE INDEX contract_contract_no_idx ON contract_contract (contract_no_key)
  WHERE contract_no_key IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX contract_contract_account_idx
  ON contract_contract (account_id) WHERE deleted_at IS NULL;
CREATE INDEX contract_contract_status_idx
  ON contract_contract (status, ends_on) WHERE deleted_at IS NULL;

CREATE TABLE contract_revision (
  ${COMMON_COLUMNS_SQL},
  contract_id TEXT NOT NULL REFERENCES contract_contract (id),
  revision_no INTEGER NOT NULL CHECK (revision_no >= 1),
  revision_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('draft', 'renewal')),
  revised_on TEXT NOT NULL ${DATE_CHECK("revised_on")},
  sender TEXT ${SIDE_CHECK("sender")},
  summary TEXT,
  file_type TEXT,
  file_id TEXT,
  currency TEXT NOT NULL ${CURRENCY_CHECK},
  starts_on TEXT ${DATE_CHECK("starts_on")},
  ends_on TEXT ${DATE_CHECK("ends_on")},
  amount INTEGER CHECK (amount IS NULL OR amount >= 0),
  increase_pct2 INTEGER,
  previous_starts_on TEXT ${DATE_CHECK("previous_starts_on")},
  previous_ends_on TEXT ${DATE_CHECK("previous_ends_on")},
  previous_amount INTEGER CHECK (previous_amount IS NULL OR previous_amount >= 0),
  previous_notice_days INTEGER,
  previous_status TEXT,
  CHECK ((file_type IS NULL) = (file_id IS NULL)),
  CHECK (kind = 'draft' OR (starts_on IS NOT NULL AND ends_on IS NOT NULL
    AND ends_on >= starts_on))
);
CREATE UNIQUE INDEX contract_revision_key_idx ON contract_revision (revision_key)
  WHERE deleted_at IS NULL;
CREATE INDEX contract_revision_contract_idx
  ON contract_revision (contract_id, revision_no) WHERE deleted_at IS NULL;

CREATE TABLE contract_scope_line (
  ${COMMON_COLUMNS_SQL},
  contract_id TEXT NOT NULL REFERENCES contract_contract (id),
  subject_type TEXT NOT NULL CHECK (subject_type IN ('party.location', 'asset.object')),
  subject_id TEXT NOT NULL,
  service_code TEXT NOT NULL,
  description TEXT,
  frequency_rule TEXT,
  quantity INTEGER CHECK (quantity IS NULL OR quantity > 0),
  unit_price INTEGER CHECK (unit_price IS NULL OR unit_price >= 0),
  note TEXT
);
CREATE INDEX contract_scope_line_contract_idx
  ON contract_scope_line (contract_id) WHERE deleted_at IS NULL;
CREATE INDEX contract_scope_line_subject_idx
  ON contract_scope_line (subject_type, subject_id) WHERE deleted_at IS NULL;

CREATE TABLE contract_visit (
  ${COMMON_COLUMNS_SQL},
  contract_id TEXT NOT NULL REFERENCES contract_contract (id),
  scope_line_id TEXT NOT NULL REFERENCES contract_scope_line (id),
  occurrence_key TEXT NOT NULL,
  visit_key TEXT NOT NULL,
  planned_on TEXT NOT NULL ${DATE_CHECK("planned_on")},
  due_on TEXT NOT NULL ${DATE_CHECK("due_on")},
  holiday INTEGER NOT NULL DEFAULT 0 CHECK (holiday IN (0, 1)),
  status TEXT NOT NULL CHECK (status IN ('planned', 'done', 'missed', 'cancelled')),
  done_on TEXT ${DATE_CHECK("done_on")},
  work_order_type TEXT,
  work_order_id TEXT,
  reason TEXT,
  cancel_cause TEXT
    CHECK (cancel_cause IS NULL OR cancel_cause IN ('contract_closed', 'renewal_undone')),
  CHECK ((work_order_type IS NULL) = (work_order_id IS NULL))
);
CREATE UNIQUE INDEX contract_visit_key_idx ON contract_visit (visit_key)
  WHERE deleted_at IS NULL;
CREATE INDEX contract_visit_contract_idx
  ON contract_visit (contract_id, due_on) WHERE deleted_at IS NULL;
CREATE INDEX contract_visit_line_idx
  ON contract_visit (scope_line_id, due_on) WHERE deleted_at IS NULL;

CREATE TABLE contract_obligation (
  ${COMMON_COLUMNS_SQL},
  contract_id TEXT NOT NULL REFERENCES contract_contract (id),
  kind TEXT NOT NULL CHECK (kind IN ('delivery', 'payment', 'price_update', 'insurance',
    'guarantee', 'report', 'renewal', 'other')),
  party TEXT NOT NULL ${SIDE_CHECK("party")},
  title TEXT NOT NULL,
  due_on TEXT NOT NULL ${DATE_CHECK("due_on")},
  recurrence_rule TEXT,
  responsible_user_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('open', 'done', 'cancelled')),
  done_on TEXT ${DATE_CHECK("done_on")},
  cancel_reason TEXT,
  evidence_type TEXT,
  evidence_id TEXT,
  task_type TEXT,
  task_id TEXT,
  previous_id TEXT REFERENCES contract_obligation (id),
  obligation_key TEXT,
  note TEXT,
  CHECK ((evidence_type IS NULL) = (evidence_id IS NULL)),
  CHECK ((task_type IS NULL) = (task_id IS NULL))
);
CREATE UNIQUE INDEX contract_obligation_key_idx ON contract_obligation (obligation_key)
  WHERE obligation_key IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX contract_obligation_contract_idx
  ON contract_obligation (contract_id, due_on) WHERE deleted_at IS NULL;
CREATE INDEX contract_obligation_due_idx
  ON contract_obligation (status, due_on) WHERE deleted_at IS NULL;
`;

/** The steps, in order: step `n` takes the tables from version `n - 1` to `n`. */
const CONTRACT_SCHEMA_STEPS: readonly ModuleStep[] = Object.freeze([
  CONTRACT_SCHEMA_SQL,
]);

/** The version this package's service expects. */
const CONTRACT_SCHEMA_VERSION = CONTRACT_SCHEMA_STEPS.length;

/** Options of `migrateContractSchema`. */
type MigrateContractOptions = {
  /** The host's transaction helper; default savepoints, which nest in the host's transaction. */
  transaction?: Transaction;
};

/**
 * Brings the module's tables to `CONTRACT_SCHEMA_VERSION` with `@handijitcom/data`'s module
 * migration (`migrateModule`, version in `contract_schema`), inside one transaction.
 * Idempotent. Call it after `migrateDataTables` and `@handijitcom/domain-party`'s
 * `migratePartySchema` (whose accounts it references). A database newer than this package
 * throws data's `SchemaTooNewError` instead of being changed.
 */
const migrateContractSchema = (
  db: SqlConnection,
  { transaction }: MigrateContractOptions = {}
): { from: number; to: number } =>
  migrateModule(db, {
    name: "contract",
    steps: CONTRACT_SCHEMA_STEPS,
    ...(transaction === undefined ? {} : { transaction }),
  });

/**
 * The module as an engine's migration chain takes it (`@handijitcom/engine-kit`'s
 * `defineEngineModule`): its name, layer, tables and steps, after `party` (the accounts it
 * references). `contract_schema`, the version table, is among the tables.
 */
const CONTRACT_MODULE = Object.freeze({
  name: "contract",
  layer: "domain",
  tables: Object.freeze(Object.values(CONTRACT_TABLES)),
  steps: CONTRACT_SCHEMA_STEPS,
  after: Object.freeze(["party"]),
} as const);

/** The version of the module's tables in `db` (0: none). Reads only. */
const contractSchemaVersion = (db: SqlConnection): number =>
  moduleSchemaVersion(db, "contract");

export {
  CONTRACT_MODULE,
  CONTRACT_SCHEMA_SQL,
  CONTRACT_SCHEMA_STEPS,
  CONTRACT_SCHEMA_VERSION,
  contractSchemaVersion,
  migrateContractSchema,
};
export type { MigrateContractOptions };
