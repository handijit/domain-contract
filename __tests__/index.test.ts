import { describe, expect, test } from "vitest";

import * as pure from "../lib/index";
import * as sqlite from "../lib/sqlite";

const names = (module: object): string[] => Object.keys(module).sort();

// The sentinel of the public contract: a name that appears or disappears here is a release
// decision (minor or major), never an accident.
describe("the public API", () => {
  test("sentinel: the pure entry exports exactly its documented names", () => {
    expect(names(pure)).toEqual(
      [
        "CALENDAR_KINDS",
        "CONTRACT_KINDS",
        "CONTRACT_RECORD_TYPES",
        "CONTRACT_REFUSAL_CODES",
        "CONTRACT_STATUSES",
        "CONTRACT_TEXTS",
        "ContractError",
        "DEFAULT_EXPIRY_THRESHOLDS",
        "DEFAULT_HORIZON_DAYS",
        "MAX_AMOUNT",
        "MAX_DATE",
        "MAX_DAYS",
        "MAX_HORIZON_DAYS",
        "MAX_PCT2",
        "MAX_PRICE",
        "MAX_QUANTITY",
        "MIN_DATE",
        "MIN_PCT2",
        "OBLIGATION_KINDS",
        "OBLIGATION_STATES",
        "OBLIGATION_STATUSES",
        "PREPARATION_STATUSES",
        "RENEWAL_TYPES",
        "REVISION_KINDS",
        "SIDES",
        "STATUS_FLOW",
        "SUBJECT_TYPES",
        "VISIT_STATUSES",
        "canMoveTo",
        "checker",
        "contractError",
        "effectiveTerms",
        "expiryThreshold",
        "fieldErrorsOf",
        "fieldsOf",
        "fillText",
        "hasErrors",
        "holidayFlag",
        "horizonEnd",
        "isContractError",
        "isPreparation",
        "lastNoticeDay",
        "mergeContractTexts",
        "obligationState",
        "remainingDays",
        "renewalAmount",
        "renewalTaskDay",
        "reviveContractError",
        "termOn",
        "toFieldIssues",
        "validateContractInput",
        "validateGenerateInput",
        "validateObligationInput",
        "validateRenewInput",
        "validateRevisionInput",
        "validateScopeLineInput",
      ].sort()
    );
  });

  test("sentinel: the sqlite entry exports exactly its documented names", () => {
    expect(names(sqlite)).toEqual(
      [
        "CONTRACT_MODULE",
        "CONTRACT_SCHEMA_SQL",
        "CONTRACT_SCHEMA_STEPS",
        "CONTRACT_SCHEMA_VERSION",
        "CONTRACT_TABLES",
        "contractSchemaVersion",
        "createContractService",
        "migrateContractSchema",
      ].sort()
    );
  });

  test("the fixed lists are what the engine document names", () => {
    expect(pure.CONTRACT_KINDS).toEqual([
      "maintenance",
      "corporate",
      "safekeeping",
    ]);
    expect(pure.SUBJECT_TYPES).toEqual(["party.location", "asset.object"]);
    expect(pure.CALENDAR_KINDS).toEqual([
      "end",
      "notice",
      "renewal",
      "obligation",
    ]);
    expect(pure.DEFAULT_HORIZON_DAYS).toBe(90);
    expect(Object.isFrozen(pure.CONTRACT_RECORD_TYPES)).toBe(true);
  });
});
