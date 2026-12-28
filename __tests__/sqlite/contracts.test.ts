import { describe, expect, test } from "vitest";

import { CONTRACT_TEXTS } from "../../lib/index";
import {
  fieldsOf,
  LIFT_A,
  MISSING,
  monthly,
  reasonOf,
  refusal,
  setup,
  USER,
} from "../support/contract";

const F = CONTRACT_TEXTS.fields;

describe("saving a contract", () => {
  test("adds a draft with its defaults and reads its term in force and days left", () => {
    const { service, acme } = setup();
    const contract = service.contracts.save({
      kind: "corporate",
      accountId: acme,
      currency: "TRY",
      startsOn: "2026-01-01",
      endsOn: "2026-12-31",
      renewalTaskDays: 30,
      noticeDays: 30,
    });
    expect(contract).toMatchObject({
      version: 1,
      status: "draft",
      kind: "corporate",
      accountId: acme,
      renewalType: "none",
      contractNo: null,
      amount: null,
      termStartsOn: "2026-01-01",
      remainingDays: 49,
      effective: {
        startsOn: "2026-01-01",
        endsOn: "2026-12-31",
        noticeDays: 30,
        lastNoticeOn: "2026-12-01",
      },
    });
  });

  test("keeps every field and changes them under the optimistic lock, the version required", () => {
    const { service, maintenance } = setup();
    const full = service.contracts.save(
      maintenance({
        contractNo: "SZ-2026-001",
        title: "Asansör bakım sözleşmesi",
        responsibleUserId: USER,
        paymentTerms: "monthly",
        renewalType: "automatic",
        noticeDays: 30,
        increasePct2: 2500,
        scopeNote: "Aylık bakım",
        outOfScopeNote: "Parça ücretlidir",
        note: "Not",
      })
    );
    expect(full).toMatchObject({
      contractNo: "SZ-2026-001",
      responsibleUserId: USER,
      paymentTerms: "monthly",
      increasePct2: 2500,
      scopeNote: "Aylık bakım",
      outOfScopeNote: "Parça ücretlidir",
      note: "Not",
    });
    const changed = service.contracts.save({
      ...maintenance({ contractNo: "sz-2026-001", title: "Yeni ad" }),
      id: full.id,
      version: full.version,
    });
    expect(changed).toMatchObject({ version: 2, title: "Yeni ad" });
    expect(
      refusal(() =>
        service.contracts.save({ ...maintenance(), id: full.id, version: 1 })
      ).code
    ).toBe("VERSION_CONFLICT");
    expect(
      fieldsOf(() => service.contracts.save({ ...maintenance(), id: full.id }))
    ).toEqual({ version: F.required });
  });

  test("a number is unique among live contracts without regard to case", () => {
    const { service, maintenance } = setup();
    const first = service.contracts.save(maintenance({ contractNo: "ŞZ-1" }));
    const error = refusal(() =>
      service.contracts.save(maintenance({ contractNo: "şz-1" }))
    );
    expect(error.code).toBe("CONFLICT");
    expect(error.details).toMatchObject({ reason: "contractNoTaken" });
    expect(error.message).toContain("şz-1");
    expect(
      fieldsOf(() =>
        service.contracts.save(maintenance({ contractNo: "şz-1" }))
      )
    ).toHaveProperty("contractNo");
    service.contracts.setStatus(first.id, {
      status: "terminated",
      reason: "Hata",
      version: 1,
    });
    // A terminated contract keeps its number; a new one takes another.
    expect(
      service.contracts.save(maintenance({ contractNo: "SZ-2" })).contractNo
    ).toBe("SZ-2");
  });

  test("refuses a status change, a missing account or contract, and a currency in use", () => {
    const { service, maintenance } = setup();
    const a = service.contracts.save(maintenance());
    expect(
      fieldsOf(() =>
        service.contracts.save({
          ...maintenance({ status: "ended" }),
          id: a.id,
          version: 1,
        })
      )
    ).toEqual({ status: F.statusLocked });
    const lost = refusal(() =>
      service.contracts.save(maintenance({ accountId: MISSING }))
    );
    expect(lost.code).toBe("NOT_FOUND");
    expect(lost.details).toEqual({ reason: "accountNotFound" });
    expect(
      reasonOf(() =>
        service.contracts.save({ ...maintenance(), id: MISSING, version: 1 })
      )
    ).toBe("notFound");
    // A currency changes freely until a revision keeps it.
    expect(
      service.contracts.save({
        ...maintenance({ currency: "EUR" }),
        id: a.id,
        version: 1,
      }).currency
    ).toBe("EUR");
    service.revisions.addDraft({ contractId: a.id });
    const locked = refusal(() =>
      service.contracts.save({ ...maintenance(), id: a.id, version: 2 })
    );
    expect([locked.code, locked.details?.reason]).toEqual([
      "BLOCKED",
      "currencyLocked",
    ]);
    const notFound = refusal(() => service.contracts.get(42 as never));
    expect(notFound.code).toBe("NOT_FOUND");
    expect(notFound.details).toEqual({
      reason: "notFound",
      record: "contract",
    });
    expect(notFound.message).toBe(
      "Sözleşme bulunamadı. Liste yenilenmiş olabilir; yeniden açın."
    );
  });

  test("after a renewal the start may not pass the latest term's start, nor the end come before it", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(maintenance());
    service.contracts.renew(contract.id, { endsOn: "2027-12-31" });
    const version = service.contracts.get(contract.id).version;
    expect(
      fieldsOf(() =>
        service.contracts.save({
          ...maintenance({ startsOn: "2027-02-01", endsOn: "2027-12-31" }),
          id: contract.id,
          version,
        })
      )
    ).toEqual({
      startsOn: "Son yenilemenin başlangıcından (2027-01-01) sonra olamaz.",
    });
    expect(
      fieldsOf(() =>
        service.contracts.save({
          ...maintenance({ endsOn: "2026-12-31" }),
          id: contract.id,
          version,
        })
      )
    ).toEqual({ endsOn: F.endBeforeStart });
    const saved = service.contracts.save({
      ...maintenance({ startsOn: "2025-06-01", endsOn: "2028-06-30" }),
      id: contract.id,
      version,
    });
    expect(saved).toMatchObject({
      startsOn: "2025-06-01",
      termStartsOn: "2027-01-01",
      endsOn: "2028-06-30",
    });
  });
});

describe("listing contracts", () => {
  test("every filter, the search folded, the term read for a day", () => {
    const { service, maintenance, beta } = setup();
    const a = service.contracts.save(
      maintenance({
        contractNo: "BAKIM-İSTANBUL",
        title: "Şişli asansörleri",
        responsibleUserId: USER,
      })
    );
    const b = service.contracts.save(
      maintenance({
        kind: "safekeeping",
        accountId: beta,
        status: "draft",
        startsOn: "2026-03-01",
      })
    );
    const ids = (query: Parameters<typeof service.contracts.list>[0]) =>
      service.contracts.list(query).map((each) => each.id);
    expect(ids(undefined)).toEqual([a.id, b.id]);
    expect(ids({ status: "draft" })).toEqual([b.id]);
    expect(ids({ status: ["active", "draft"] })).toEqual([a.id, b.id]);
    expect(ids({ kind: "safekeeping" })).toEqual([b.id]);
    expect(ids({ accountId: beta })).toEqual([b.id]);
    expect(ids({ responsibleUserId: USER })).toEqual([a.id]);
    expect(ids({ search: "sisli ISTANBUL" })).toEqual([a.id]);
    expect(ids({ search: "  " })).toEqual([a.id, b.id]);
    expect(ids({ search: "yok" })).toEqual([]);
    expect(ids({ search: 5 as never })).toEqual([a.id, b.id]);
    expect(
      service.contracts.list({ asOf: "2026-12-01" })[0]?.remainingDays
    ).toBe(30);
    expect(
      service.contracts.get(a.id, { asOf: "2026-12-31" }).remainingDays
    ).toBe(0);
    expect(fieldsOf(() => service.contracts.list({ asOf: "dün" }))).toEqual({
      asOf: F.invalidDate,
    });
  });
});

describe("the status flow", () => {
  test("moves through preparation into force; refuses a step the flow lacks", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(maintenance({ status: undefined }));
    expect(
      service.contracts.setStatus(contract.id, {
        status: "approval",
        version: 1,
      }).status
    ).toBe("approval");
    const active = service.contracts.setStatus(contract.id, {
      status: "active",
      version: 2,
    });
    expect(active.status).toBe("active");
    const error = refusal(() =>
      service.contracts.setStatus(contract.id, { status: "draft", version: 3 })
    );
    expect(error.code).toBe("WRONG_STATUS");
    expect(error.details).toEqual({
      reason: "statusFlow",
      from: "active",
      to: "draft",
    });
    expect(error.message).toBe(
      "Sözleşme “yürürlükte” durumundan “taslak” durumuna geçemez."
    );
    expect(
      fieldsOf(() =>
        service.contracts.setStatus(contract.id, { status: "x" } as never)
      )
    ).toEqual({ status: F.invalidChoice, version: F.required });
  });

  test("a termination taken back plans again what it cancelled, and nothing else", () => {
    const { service, maintenance, setDay } = setup();
    const contract = service.contracts.save(maintenance());
    const line = (serviceCode: string, start: string) =>
      service.scope.save({
        contractId: contract.id,
        subject: LIFT_A,
        serviceCode,
        frequencyRule: monthly(start),
      });
    line("BAKIM", "2026-01-15");
    const gone = line("TEMIZLIK", "2026-01-20");
    service.visits.generate({ days: 60 });
    const byHand = service.visits
      .list({ contractId: contract.id })
      .find(({ dueOn }) => dueOn === "2026-11-15");
    service.visits.cancel(byHand?.id as string, { reason: "Tatil" });
    expect(
      refusal(() => service.contracts.reopen(contract.id, 1))
    ).toMatchObject({
      code: "WRONG_STATUS",
      message: "Sözleşme yürürlükte; geri alınacak bir fesih yok.",
      details: { reason: "notTerminated" },
    });
    const closed = service.contracts.setStatus(contract.id, {
      status: "terminated",
      version: 1,
    });
    service.scope.remove(gone.id, gone.version);
    // Taken back after the day of a cancelled visit passed: it was not made, and is seen again.
    setDay("2026-12-16");
    const open = service.contracts.reopen(contract.id, closed.version);
    expect(open).toMatchObject({
      status: "active",
      terminatedOn: null,
      terminationReason: null,
    });
    expect(
      service.visits
        .list({ contractId: contract.id, status: "planned" })
        .map(({ dueOn, reason }) => [dueOn, reason])
    ).toEqual([["2026-12-15", null]]);
    expect(service.visits.get(byHand?.id as string).status).toBe("cancelled");
  });

  test("a termination takes its reason and its day and cancels the planned visits after it", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(maintenance());
    service.scope.save({
      contractId: contract.id,
      subject: LIFT_A,
      serviceCode: "BAKIM",
      frequencyRule: monthly(),
    });
    service.visits.generate({ days: 60 });
    const ended = service.contracts.setStatus(contract.id, {
      status: "terminated",
      on: "2026-11-30",
      reason: "Ödeme yapılmadı",
      version: 1,
    });
    expect(ended).toMatchObject({
      status: "terminated",
      terminatedOn: "2026-11-30",
      terminationReason: "Ödeme yapılmadı",
    });
    expect(
      service.visits
        .list({ contractId: contract.id })
        .map((visit) => [visit.dueOn, visit.status, visit.reason])
    ).toEqual([
      ["2026-11-15", "planned", null],
      ["2026-12-15", "cancelled", "Sözleşme feshedildi."],
    ]);
    // Terminated today when no day is given.
    const other = service.contracts.save(maintenance());
    expect(
      service.contracts.setStatus(other.id, {
        status: "terminated",
        version: 1,
      })
    ).toMatchObject({ terminatedOn: "2026-11-12", terminationReason: null });
  });

  test("not renewed: the reason and the firm are required; visits stop after the end", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(
      maintenance({ endsOn: "2026-12-20" })
    );
    service.scope.save({
      contractId: contract.id,
      subject: LIFT_A,
      serviceCode: "BAKIM",
      frequencyRule: monthly("2026-01-15", { end: { until: "2027-12-31" } }),
    });
    service.visits.generate({ days: 30 });
    expect(
      fieldsOf(() => service.contracts.markLost(contract.id, {} as never))
    ).toEqual({ reason: F.required, lostTo: F.required, version: F.required });
    const lost = service.contracts.markLost(contract.id, {
      reason: "Fiyat",
      lostTo: "Rakip Asansör",
      version: 1,
    });
    expect(lost).toMatchObject({
      status: "not_renewed",
      lostReason: "Fiyat",
      lostTo: "Rakip Asansör",
    });
    // The visit before the end stays planned: the contract runs to its end.
    expect(
      service.visits.list({ contractId: contract.id }).map((v) => v.status)
    ).toEqual(["planned"]);
    expect(
      reasonOf(() =>
        service.contracts.markLost(contract.id, {
          reason: "x",
          lostTo: "y",
          version: 2,
        })
      )
    ).toBe("statusFlow");
  });

  test("an ended contract cancels the planned visits after today and may still be marked lost", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(maintenance());
    service.scope.save({
      contractId: contract.id,
      subject: LIFT_A,
      serviceCode: "BAKIM",
      frequencyRule: monthly(),
    });
    service.visits.generate({ days: 60 });
    service.contracts.setStatus(contract.id, { status: "ended", version: 1 });
    expect(
      service.visits.list({ contractId: contract.id }).map((v) => v.status)
    ).toEqual(["cancelled", "cancelled"]);
    expect(
      service.contracts.markLost(contract.id, {
        reason: "Kapandı",
        lostTo: "-",
        version: 2,
      }).status
    ).toBe("not_renewed");
  });
});

describe("removing a contract", () => {
  test("only one never in force, with its own records", () => {
    const { service, db, maintenance } = setup();
    const active = service.contracts.save(maintenance());
    const error = refusal(() => service.contracts.remove(active.id, 1));
    expect([error.code, error.details?.reason]).toEqual([
      "WRONG_STATUS",
      "contractInForce",
    ]);
    expect(error.message).toContain("yürürlükte");
    const draft = service.contracts.save(maintenance({ status: "draft" }));
    service.revisions.addDraft({ contractId: draft.id });
    service.scope.save({
      contractId: draft.id,
      subject: LIFT_A,
      serviceCode: "BAKIM",
    });
    service.obligations.save({
      contractId: draft.id,
      kind: "report",
      title: "Rapor",
      dueOn: "2026-12-01",
    });
    expect(
      fieldsOf(() => service.contracts.remove(draft.id, undefined as never))
    ).toEqual({ version: F.required });
    service.contracts.remove(draft.id, 1);
    expect(reasonOf(() => service.contracts.get(draft.id))).toBe("notFound");
    const live = db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM contract_revision WHERE deleted_at IS NULL)
          + (SELECT COUNT(*) FROM contract_scope_line WHERE deleted_at IS NULL)
          + (SELECT COUNT(*) FROM contract_obligation WHERE deleted_at IS NULL) AS n`
      )
      .get() as { n: number };
    expect(live.n).toBe(0);
    expect(service.contracts.list().map((each) => each.id)).toEqual([
      active.id,
    ]);
  });
});
