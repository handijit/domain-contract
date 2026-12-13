import { DatabaseSync } from "node:sqlite";

import {
  createDataContext,
  migrateDataTables,
  initCompany,
} from "@handijitcom/data/sqlite";
import { migratePartySchema } from "@handijitcom/domain-party/sqlite";
import { describe, expect, test } from "vitest";

import {
  CONTRACT_MODULE,
  CONTRACT_SCHEMA_SQL,
  CONTRACT_SCHEMA_STEPS,
  CONTRACT_SCHEMA_VERSION,
  CONTRACT_TABLES,
  contractSchemaVersion,
  createContractService,
  migrateContractSchema,
} from "../../lib/sqlite";
import { openDb, setup } from "../support/contract";

describe("the schema", () => {
  test("one step, idempotent, after the parties, inside the host's transaction", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    migratePartySchema(db);
    expect(contractSchemaVersion(db)).toBe(0);
    let calls = 0;
    expect(
      migrateContractSchema(db, {
        transaction: (work) => {
          calls += 1;
          return work();
        },
      })
    ).toEqual({ from: 0, to: 1 });
    expect(calls).toBe(1);
    expect(migrateContractSchema(db)).toEqual({ from: 1, to: 1 });
    expect(contractSchemaVersion(db)).toBe(CONTRACT_SCHEMA_VERSION);
    expect(CONTRACT_SCHEMA_STEPS).toEqual([CONTRACT_SCHEMA_SQL]);
    const tables = (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'contract_%' ORDER BY name"
        )
        .all() as { name: string }[]
    ).map((row) => row.name);
    expect(tables).toEqual([
      "contract_contract",
      "contract_obligation",
      "contract_revision",
      "contract_schema",
      "contract_scope_line",
      "contract_visit",
    ]);
  });

  test("the module an engine's chain takes: name, layer, tables, steps and after", () => {
    expect(CONTRACT_MODULE).toEqual({
      name: "contract",
      layer: "domain",
      tables: Object.values(CONTRACT_TABLES),
      steps: CONTRACT_SCHEMA_STEPS,
      after: ["party"],
    });
    expect(Object.isFrozen(CONTRACT_MODULE)).toBe(true);
    expect(CONTRACT_MODULE.tables.map((table) => table.name)).toEqual([
      "contract_contract",
      "contract_revision",
      "contract_scope_line",
      "contract_visit",
      "contract_obligation",
      "contract_schema",
    ]);
  });

  test("the account is a foreign key; a scope line covers a location or an object only", () => {
    const { db, service, maintenance } = setup();
    const contract = service.contracts.save(maintenance());
    expect(() =>
      db
        .prepare("UPDATE contract_contract SET account_id = ? WHERE id = ?")
        .run("0193a3c4-7e21-7a3b-9c4d-000000000000", contract.id)
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      db
        .prepare("UPDATE contract_contract SET kind = 'lease' WHERE id = ?")
        .run(contract.id)
    ).toThrow(/CHECK/);
    expect(() =>
      db
        .prepare(
          "INSERT INTO contract_scope_line (id, created_at, updated_at, contract_id, subject_type, subject_id, service_code) VALUES (?, ?, ?, ?, 'party.account', ?, 'X')"
        )
        .run(
          "0193a3c4-7e21-7a3b-9c4d-0000000000aa",
          "2026-11-12T07:00:00.000Z",
          "2026-11-12T07:00:00.000Z",
          contract.id,
          contract.id
        )
    ).toThrow(/CHECK/);
  });

  test("today is the company's: its time zone from the file when none is given", () => {
    const db = openDb();
    const data = createDataContext(db, {
      now: () => Date.parse("2026-11-12T22:30:00.000Z"),
    });
    expect(
      createContractService(data).calendar({
        from: "2026-11-01",
        to: "2026-11-30",
      })
    ).toEqual([]);
    expect(createContractService(data).visits.generate({ days: 1 }).from).toBe(
      "2026-11-13"
    );
    initCompany(data, {
      id: "0193a3c4-7e21-7a3b-9c4d-0000000000ff",
      name: "Firma",
      time_zone: "UTC",
    } as never);
    expect(createContractService(data).visits.generate({ days: 1 }).from).toBe(
      "2026-11-12"
    );
  });
});
