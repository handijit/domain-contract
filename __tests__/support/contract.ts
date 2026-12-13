import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import {
  createPartyStore,
  migratePartySchema,
} from "@handijitcom/domain-party/sqlite";

import type { ContractError, ContractInput, Ref } from "../../lib/index";
import { createContractService, migrateContractSchema } from "../../lib/sqlite";
import type { ContractServiceOptions } from "../../lib/sqlite";

/** 12 November 2026, 10:00 in Istanbul. */
const NOW = Date.parse("2026-11-12T07:00:00.000Z");

/** A fresh database with data's, the parties' and this module's tables. */
const openDb = (path = ":memory:"): DatabaseSync => {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  migrateDataTables(db);
  migratePartySchema(db);
  migrateContractSchema(db);
  return db;
};

/** Two lifts of `domain-asset`, the covered objects of the tests. */
const LIFT_A: Ref = {
  type: "asset.object",
  id: "0193a3c4-7e21-7a3b-9c4d-00000000a001",
};
const LIFT_B: Ref = {
  type: "asset.object",
  id: "0193a3c4-7e21-7a3b-9c4d-00000000a002",
};
/** A location of an account (`party.location`). */
const SITE: Ref = {
  type: "party.location",
  id: "0193a3c4-7e21-7a3b-9c4d-00000000c001",
};

/** A file of `domain-attachment`. */
const FILE: Ref = {
  type: "attachment.document",
  id: "0193a3c4-7e21-7a3b-9c4d-0000000000f1",
};
/** A work order and a task of other packages. */
const WORK_ORDER: Ref = {
  type: "workorder.work_order",
  id: "0193a3c4-7e21-7a3b-9c4d-0000000000b1",
};
const TASK: Ref = {
  type: "reminder.task",
  id: "0193a3c4-7e21-7a3b-9c4d-0000000000d1",
};
/** A user of `access`. */
const USER = "0193a3c4-7e21-7a3b-9c4d-0000000000e1";
/** An id nothing has. */
const MISSING = "0193a3c4-7e21-7a3b-9c4d-000000000000";

/** A monthly rule from a day: the 15th of every month by default. */
const monthly = (
  start = "2026-01-15",
  extra: Record<string, unknown> = {}
) => ({
  schema: 1,
  frequency: "monthly",
  start,
  ...extra,
});

/**
 * The service over a fresh database, a clock at `start` (each write 1 ms later) that `setDay`
 * moves to 10:00 in Istanbul of a day, two customer accounts, and a one-year maintenance
 * contract input of the first, in force, 1 000,00 TL.
 */
const setup = (
  options: ContractServiceOptions = {},
  { path = ":memory:", start = NOW } = {}
) => {
  const db = openDb(path);
  let now = start;
  const data: DataContext = createDataContext(db, {
    now: () => (now += 1),
    actor: () => "ayse",
  });
  const party = createPartyStore(data);
  const account = (name: string): string =>
    party.accounts.ensure(party.contacts.save({ kind: "customer", name }).id)
      .id;
  const acme = account("Acme Yönetim");
  const beta = account("Beta Site");
  const service = createContractService(data, {
    timeZone: "Europe/Istanbul",
    ...options,
  });
  const maintenance = (over: Partial<ContractInput> = {}): ContractInput => ({
    kind: "maintenance",
    accountId: acme,
    currency: "TRY",
    amount: 100_000,
    startsOn: "2026-01-01",
    endsOn: "2026-12-31",
    renewalTaskDays: 60,
    status: "active",
    ...over,
  });
  return {
    db,
    data,
    party,
    service,
    acme,
    beta,
    maintenance,
    /** Moves the clock to 10:00 in Istanbul on `day`. */
    setDay: (day: string): void => {
      now = Date.parse(`${day}T07:00:00.000Z`);
    },
  };
};

/** The refusal `work` throws, for its code, fields and details. */
const refusal = (work: () => unknown): ContractError => {
  try {
    work();
  } catch (error) {
    return error as ContractError;
  }
  throw new Error("nothing was refused");
};

/** The reason of a refusal (`details.reason`), or data's code. */
const reasonOf = (work: () => unknown): string => {
  const error = refusal(work);
  return (error.details?.reason as string | undefined) ?? error.code;
};

/** The field errors of a refusal, as a form reads them. */
const fieldsOf = (work: () => unknown): Record<string, string> =>
  Object.fromEntries(
    refusal(work).fields.map(({ field, message }) => [field, message])
  );

export {
  FILE,
  fieldsOf,
  LIFT_A,
  LIFT_B,
  MISSING,
  monthly,
  NOW,
  openDb,
  reasonOf,
  refusal,
  setup,
  SITE,
  TASK,
  USER,
  WORK_ORDER,
};
