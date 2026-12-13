import { describe, expect, test } from "vitest";

import {
  checker,
  CONTRACT_REFUSAL_CODES,
  CONTRACT_TEXTS,
  ContractError,
  contractError,
  fieldErrorsOf,
  fillText,
  hasErrors,
  isContractError,
  MAX_AMOUNT,
  mergeContractTexts,
  reviveContractError,
  toFieldIssues,
  validateContractInput,
  validateGenerateInput,
  validateObligationInput,
  validateRenewInput,
  validateRevisionInput,
  validateScopeLineInput,
} from "../../lib/index";

const T = CONTRACT_TEXTS;
const F = T.fields;
const ID = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71";
const ID2 = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c72";
const CONTRACT = {
  kind: "maintenance",
  accountId: ID,
  currency: "TRY",
  startsOn: "2026-01-01",
  endsOn: "2026-12-31",
  renewalTaskDays: 60,
};

describe("the checker", () => {
  test("text: trimmed, required, too long, not text", () => {
    const c = checker(T);
    expect(c.text("a", "  x  ")).toBe("x");
    expect(c.text("b", "  ")).toBeNull();
    expect(c.text("c", null, { required: true })).toBeNull();
    expect(c.text("d", 5)).toBeNull();
    expect(c.text("e", "abcd", { max: 3 })).toBeNull();
    expect(c.errors).toEqual({
      c: F.required,
      d: F.invalidValue,
      e: fillText(F.tooLong, { max: 3 }),
    });
  });

  test("date: a calendar day from 1900 to 2999", () => {
    const c = checker(T);
    expect(c.date("a", "1900-01-01")).toBe("1900-01-01");
    expect(c.date("b", "2999-12-31")).toBe("2999-12-31");
    expect(c.date("c", "1899-12-31")).toBeNull();
    expect(c.date("d", "3000-01-01")).toBeNull();
    expect(c.date("e", "2026-02-30")).toBeNull();
    expect(c.date("f", undefined, { required: true })).toBeNull();
    expect(c.date("g", undefined)).toBeNull();
    expect(Object.keys(c.errors)).toEqual(["c", "d", "e", "f"]);
  });

  test("whole: safe integers within the range, at its edges", () => {
    const c = checker(T);
    expect(c.whole("a", 0)).toBe(0);
    expect(c.whole("b", 3650)).toBe(3650);
    expect(c.whole("c", 3651)).toBeNull();
    expect(c.whole("d", -1)).toBeNull();
    expect(c.whole("e", 1.5)).toBeNull();
    expect(c.whole("f", "3")).toBeNull();
    expect(c.whole("g", undefined, { required: true })).toBeNull();
    expect(c.whole("h", null)).toBeNull();
    expect(c.errors.c).toBe(fillText(F.wholeNumber, { min: 0, max: 3650 }));
    expect(c.errors.g).toBe(F.required);
    expect(c.errors.h).toBeUndefined();
  });

  test("id: a UUIDv7, optional unless required", () => {
    const c = checker(T);
    expect(c.id("a", ID)).toBe(ID);
    expect(c.id("b", "x1")).toBeNull();
    expect(c.id("c", undefined)).toBeNull();
    expect(c.id("d", "", { required: false })).toBeNull();
    expect(c.errors).toEqual({ b: F.invalidId, c: F.required });
  });

  test("ref: a type of two words and an id; optional unless required", () => {
    const c = checker(T);
    expect(c.ref("a", { type: "asset.object", id: ID })).toEqual({
      type: "asset.object",
      id: ID,
    });
    expect(c.ref("b", null)).toBeNull();
    expect(c.ref("c", undefined, { required: true })).toBeNull();
    expect(c.ref("d", { type: "Asset", id: ID })).toBeNull();
    expect(c.ref("e", "asset.object")).toBeNull();
    expect(c.errors).toEqual({
      "c.type": F.required,
      "c.id": F.required,
      "d.type": F.invalidType,
      "e.type": F.required,
      "e.id": F.required,
    });
  });

  test("choice, currency, version", () => {
    const c = checker(T);
    expect(c.choice("d", "us", ["us", "counterparty"])).toBe("us");
    expect(c.choice("e", "them", ["us", "counterparty"])).toBeNull();
    expect(c.choice("f", undefined, ["us"], "us")).toBe("us");
    expect(c.choice("g", undefined, ["us"])).toBeNull();
    expect(c.currency("h", "USD")).toBe("USD");
    expect(c.currency("i", "HAS-G")).toBe("HAS-G");
    expect(c.currency("j", "usd")).toBeNull();
    expect(c.currency("k", "")).toBeNull();
    expect(c.version("l", 0)).toBeNull();
    expect(c.version("m", undefined)).toBeNull();
    expect(c.version("n", undefined, { required: true })).toBeNull();
    expect(c.errors).toEqual({
      e: F.invalidChoice,
      g: F.required,
      j: F.invalidCurrency,
      k: F.required,
      l: fillText(F.wholeNumber, { min: 1, max: Number.MAX_SAFE_INTEGER }),
      n: F.required,
    });
  });

  test("rule: a calendar rule, canonical; a broken or a meter rule is a field error", () => {
    const c = checker(T);
    expect(
      c.rule("a", { schema: 1, frequency: "yearly", start: "2026-01-01" })
    ).toMatchObject({ frequency: "yearly", start: "2026-01-01" });
    expect(c.rule("b", null)).toBeNull();
    expect(
      c.rule("c", { schema: 1, frequency: "monthly", start: "2026-13-01" })
    ).toBeNull();
    expect(
      c.rule("d", { schema: 1, meter: "km", every: 10_000, start: 0 })
    ).toBeNull();
    expect(c.errors.c).toMatch(/\S/);
    expect(c.errors.d).toBe(F.meterRule);
    expect(hasErrors(c.errors)).toBe(true);
    expect(hasErrors({ a: undefined })).toBe(false);
  });
});

describe("the validators", () => {
  test("a contract: defaults, money at its edges and every cross-field check", () => {
    const ok = validateContractInput(T, {
      ...CONTRACT,
      amount: MAX_AMOUNT,
      increasePct2: -10_000,
    });
    expect(ok.errors).toEqual({});
    expect(ok.value).toMatchObject({
      renewalType: "none",
      status: null,
      amount: MAX_AMOUNT,
      version: null,
    });
    const bad = validateContractInput(T, {
      ...CONTRACT,
      id: ID2,
      kind: "lease",
      startsOn: "2026-06-01",
      endsOn: "2026-05-31",
      amount: MAX_AMOUNT + 1,
      increasePct2: 100_001,
      status: "terminated",
    });
    expect(bad.errors).toMatchObject({
      version: F.required,
      kind: F.invalidChoice,
      endsOn: F.endBeforeStart,
      status: F.invalidChoice,
    });
    expect(Object.keys(bad.errors)).toContain("amount");
    expect(Object.keys(bad.errors)).toContain("increasePct2");
    expect(validateContractInput(T, "x").errors).toEqual({
      kind: F.required,
      accountId: F.required,
      currency: F.required,
      startsOn: F.required,
      endsOn: F.required,
      renewalTaskDays: F.required,
    });
  });

  test("a renewal: the end is required", () => {
    expect(validateRenewInput(T, {}).errors).toEqual({ endsOn: F.required });
    expect(
      validateRenewInput(T, { endsOn: "2027-12-31", amount: 1 }).value
    ).toMatchObject({ endsOn: "2027-12-31", amount: 1, startsOn: null });
  });

  test("a revision: the contract when adding, the version when changing; a sender from the sides", () => {
    expect(validateRevisionInput(T, {}, { adding: true }).errors).toEqual({
      contractId: F.required,
    });
    expect(
      validateRevisionInput(T, { sender: "them" }, { adding: false }).errors
    ).toEqual({ sender: F.invalidChoice, version: F.required });
    expect(
      validateRevisionInput(T, { sender: null, version: 1 }, { adding: false })
        .value.sender
    ).toBeNull();
  });

  test("a scope line covers a location or an object; an obligation and a visit run", () => {
    expect(
      validateScopeLineInput(T, { contractId: ID, quantity: 0 }).errors
    ).toEqual({
      "subject.type": F.required,
      "subject.id": F.required,
      serviceCode: F.required,
      quantity: fillText(F.wholeNumber, { min: 1, max: 1_000_000_000_000 }),
    });
    expect(
      validateScopeLineInput(T, {
        id: ID2,
        contractId: ID,
        serviceCode: "BAKIM",
        subject: { type: "workorder.work_order", id: ID },
      }).errors
    ).toEqual({ version: F.required, "subject.type": F.invalidSubject });
    expect(
      validateScopeLineInput(T, {
        contractId: ID,
        serviceCode: "BAKIM",
        subject: { type: "party.location", id: ID },
      }).value.subject
    ).toEqual({ type: "party.location", id: ID });
    const obligation = validateObligationInput(T, {
      contractId: ID,
      kind: "insurance",
      title: "Poliçe",
      dueOn: "2026-12-01",
    });
    expect(obligation.errors).toEqual({});
    expect(obligation.value.party).toBe("us");
    expect(
      validateObligationInput(T, { id: ID2, contractId: ID, kind: "x" }).errors
    ).toMatchObject({
      version: F.required,
      kind: F.invalidChoice,
      title: F.required,
    });
    expect(validateGenerateInput(T, undefined).value.days).toBe(90);
    expect(validateGenerateInput(T, { days: 366 }).errors).toEqual({});
    expect(validateGenerateInput(T, { days: 367 }).errors).toEqual({
      days: fillText(F.wholeNumber, { min: 1, max: 366 }),
    });
  });
});

describe("texts and errors", () => {
  test("a program's words replace the module's, group by group", () => {
    const texts = mergeContractTexts({ statuses: { active: "geçerli" } });
    expect(texts.statuses.active).toBe("geçerli");
    expect(texts.statuses.draft).toBe("taslak");
    expect(mergeContractTexts().errors).toEqual(T.errors);
    expect(fillText("{a} ve {b}", { a: 1 })).toBe("1 ve {b}");
    expect(fillText("{constructor}", {})).toBe("{constructor}");
    expect(fillText("sabit")).toBe("sabit");
  });

  test("every refusal has a sentence and an ORTAK §10 code", () => {
    expect(Object.keys(CONTRACT_REFUSAL_CODES).sort()).toEqual(
      Object.keys(T.errors).sort()
    );
    expect(
      new Set(Object.values(CONTRACT_REFUSAL_CODES)).size
    ).toBeLessThanOrEqual(5);
  });

  test("a refusal carries its sentence, fields, reason and details, and survives a process", () => {
    const error = contractError(
      T,
      "notFound",
      { record: T.records.contract },
      { fields: { kind: F.required, note: undefined }, details: { n: 1 } }
    );
    expect(error).toBeInstanceOf(ContractError);
    expect(error.name).toBe("ContractError");
    expect(error.code).toBe("NOT_FOUND");
    expect(error.message).toBe(
      "Sözleşme bulunamadı. Liste yenilenmiş olabilir; yeniden açın."
    );
    expect(fieldErrorsOf(error.fields)).toEqual({ kind: F.required });
    expect(error.details).toEqual({ n: 1, reason: "notFound" });
    expect(contractError(T, "invalid").details).toEqual({ reason: "invalid" });
    expect(contractError(T, "statusFlow").code).toBe("WRONG_STATUS");
    expect(toFieldIssues({ a: "x", b: undefined })).toEqual([
      { field: "a", message: "x" },
    ]);
    const revived = reviveContractError({
      name: "ContractError",
      message: error.message,
      code: error.code,
      fields: error.fields,
      details: { reason: "notFound" },
    } as Parameters<typeof reviveContractError>[0]);
    expect(isContractError(revived)).toBe(true);
    expect(revived.code).toBe("NOT_FOUND");
    expect(isContractError(new Error("x"))).toBe(false);
    expect(
      fieldErrorsOf([
        { field: "a", message: "1" },
        { field: "a", message: "2" },
      ])
    ).toEqual({ a: "1" });
  });
});
