#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers from npm, loads both entries
# by their published names as an ES module and as CommonJS, and runs real work through them: a
# migrated file where a maintenance contract's visits are generated once, a renewal is refused
# with its reason on a draft, and the renewal of the contract in force raises its amount.
# Run it after `npm run build`. Network access is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund --loglevel=error \
  "$TARBALL" "@handijitcom/data@^2.1.0" "@handijitcom/date@^1.0.0" \
  "@handijitcom/decimal@^1.0.0" "@handijitcom/domain-party@^1.2.0" \
  "@handijitcom/recurrence@^1.0.0" "@handijitcom/tr-codes@^1.0.0" \
  "@handijitcom/app-kit@^1.3.0" "@handijitcom/tr@^1.1.0"

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { createPartyStore, migratePartySchema } from "@handijitcom/domain-party/sqlite";
import { isContractError, renewalAmount } from "@handijitcom/domain-contract";
import { CONTRACT_MODULE, createContractService, migrateContractSchema } from "@handijitcom/domain-contract/sqlite";

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migratePartySchema(db);
migrateContractSchema(db);
const data = createDataContext(db, { now: () => Date.parse("2026-11-12T07:00:00.000Z") });
const party = createPartyStore(data);
const svc = createContractService(data);
const accountId = party.accounts.ensure(party.contacts.save({ kind: "customer", name: "Acme" }).id).id;
const base = { kind: "maintenance", accountId, currency: "TRY", amount: 100000, startsOn: "2026-01-01", endsOn: "2026-12-31", renewalTaskDays: 60 };
const contract = svc.contracts.save({ ...base, status: "active", increasePct2: 1000 });
svc.scope.save({ contractId: contract.id, subject: { type: "asset.object", id: "0193a3c4-7e21-7a3b-9c4d-00000000a001" }, serviceCode: "BAKIM", frequencyRule: { schema: 1, frequency: "monthly", start: "2026-01-15" } });
const first = svc.visits.generate().created.length;
const second = svc.visits.generate().created.length;
const draft = svc.contracts.save(base);
let reason;
try {
  svc.contracts.renew(draft.id, { endsOn: "2027-12-31" });
} catch (error) {
  if (isContractError(error)) reason = error.details.reason;
}
const renewal = svc.contracts.renew(contract.id, { endsOn: "2027-12-31" });
if (
  first !== 2 ||
  second !== 0 ||
  reason !== "renewalStatus" ||
  renewal.amount !== renewalAmount(100000, 1000) ||
  CONTRACT_MODULE.after[0] !== "party"
)
  throw new Error("ESM: the entries do not work together");
console.log("@handijitcom/domain-contract and its /sqlite entry: ESM OK");
JS

cat > cjs.cjs <<'JS'
const { DatabaseSync } = require("node:sqlite");

const { migrateDataTables } = require("@handijitcom/data/sqlite");
const { migratePartySchema } = require("@handijitcom/domain-party/sqlite");
const { ContractError, horizonEnd } = require("@handijitcom/domain-contract");
const { migrateContractSchema, CONTRACT_SCHEMA_VERSION } = require("@handijitcom/domain-contract/sqlite");

if (new ContractError("x", "BLOCKED").name !== "ContractError" || horizonEnd("2026-11-12", 90) !== "2027-02-09")
  throw new Error("CJS: the pure entry is broken");
const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migratePartySchema(db);
if (migrateContractSchema(db).to !== CONTRACT_SCHEMA_VERSION)
  throw new Error("CJS: the sqlite entry is broken");
console.log("@handijitcom/domain-contract and its /sqlite entry: CJS OK");
JS

node esm.mjs
node cjs.cjs
