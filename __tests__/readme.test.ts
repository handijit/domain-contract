import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import {
  createPartyStore,
  migratePartySchema,
} from "@handijitcom/domain-party/sqlite";
import { expect, test } from "vitest";

import { createContractService, migrateContractSchema } from "../lib/sqlite";

// The README's quick start, as written there.
test("quick start", () => {
  const db = new DatabaseSync(":memory:");
  migrateDataTables(db);
  migratePartySchema(db);
  migrateContractSchema(db);
  const data = createDataContext(db, {
    now: () => Date.parse("2026-11-12T07:00:00.000Z"),
  });
  const party = createPartyStore(data);
  const contracts = createContractService(data);

  const accountId = party.accounts.ensure(
    party.contacts.save({ kind: "customer", name: "Acme Yönetim" }).id
  ).id;
  const contract = contracts.contracts.save({
    kind: "maintenance",
    accountId,
    currency: "TRY",
    amount: 100_000,
    startsOn: "2026-01-01",
    endsOn: "2026-12-31",
    renewalTaskDays: 60,
    noticeDays: 30,
    increasePct2: 1250,
    status: "active",
  });
  contracts.scope.save({
    contractId: contract.id,
    subject: {
      type: "asset.object",
      id: "0193a3c4-7e21-7a3b-9c4d-00000000a001",
    },
    serviceCode: "BAKIM",
    frequencyRule: {
      schema: 1,
      frequency: "monthly",
      start: "2026-01-15",
      nonBusinessDay: { action: "forward" },
    },
  });

  const run = contracts.visits.generate();
  expect(run.created.map((visit) => [visit.dueOn, visit.holiday])).toEqual([
    ["2026-11-16", true],
    ["2026-12-15", false],
  ]);
  expect(contracts.visits.generate().created.length).toBe(0);
  expect(contracts.contracts.scanRenewals().created[0]?.dueOn).toBe(
    "2026-12-31"
  );
  const renewal = contracts.contracts.renew(contract.id, {
    endsOn: "2027-12-31",
  });
  expect(renewal.amount).toBe(112_500);
});
