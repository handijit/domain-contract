import { describe, expect, test } from "vitest";

import { CONTRACT_TEXTS } from "../../lib/index";
import {
  fieldsOf,
  FILE,
  LIFT_A,
  monthly,
  reasonOf,
  refusal,
  setup,
  USER,
} from "../support/contract";

const F = CONTRACT_TEXTS.fields;

describe("renewing a contract", () => {
  test("by default: from the day after the end, the contract's increase on the amount", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(
      maintenance({ increasePct2: 1250, noticeDays: 30 })
    );
    const revision = service.contracts.renew(contract.id, {
      endsOn: "2027-12-31",
      summary: "2027 yenilemesi",
      file: FILE,
    });
    expect(revision).toMatchObject({
      revisionNo: 1,
      kind: "renewal",
      revisedOn: "2026-11-12",
      startsOn: "2027-01-01",
      endsOn: "2027-12-31",
      amount: 112_500,
      increasePct2: 1250,
      summary: "2027 yenilemesi",
      file: FILE,
      currency: "TRY",
      sender: null,
      previousStartsOn: "2026-01-01",
      previousEndsOn: "2026-12-31",
      previousAmount: 100_000,
      previousNoticeDays: 30,
      previousStatus: "active",
    });
    // Before the new term starts the old one is in force; from its first day the new one.
    expect(service.contracts.get(contract.id).effective).toEqual({
      startsOn: "2026-01-01",
      endsOn: "2026-12-31",
      amount: 100_000,
      noticeDays: 30,
      lastNoticeOn: "2026-12-01",
    });
    expect(
      service.contracts.get(contract.id, { asOf: "2027-01-01" })
    ).toMatchObject({
      startsOn: "2026-01-01",
      termStartsOn: "2027-01-01",
      endsOn: "2027-12-31",
      amount: 112_500,
      noticeDays: 30,
      effective: { amount: 112_500, endsOn: "2027-12-31" },
    });
  });

  test("an amount or an increase given wins; without an amount none is computed", () => {
    const { service, maintenance } = setup();
    const a = service.contracts.save(maintenance({ increasePct2: 1000 }));
    expect(
      service.contracts.renew(a.id, {
        endsOn: "2027-12-31",
        amount: 99_000,
        revisedOn: "2026-11-01",
      })
    ).toMatchObject({
      amount: 99_000,
      increasePct2: null,
      revisedOn: "2026-11-01",
    });
    const b = service.contracts.save(maintenance());
    expect(
      service.contracts.renew(b.id, { endsOn: "2027-12-31", increasePct2: 500 })
        .amount
    ).toBe(105_000);
    const c = service.contracts.save(maintenance());
    expect(service.contracts.renew(c.id, { endsOn: "2027-12-31" }).amount).toBe(
      100_000
    );
    const d = service.contracts.save(maintenance({ amount: null }));
    expect(
      service.contracts.renew(d.id, {
        startsOn: "2027-02-01",
        endsOn: "2028-01-31",
      })
    ).toMatchObject({ amount: null, startsOn: "2027-02-01" });
  });

  test("an ended contract comes back into force; the second renewal numbers on", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(maintenance());
    service.revisions.addDraft({ contractId: contract.id });
    service.contracts.setStatus(contract.id, { status: "ended", version: 1 });
    const revision = service.contracts.renew(contract.id, {
      endsOn: "2027-12-31",
    });
    expect(revision).toMatchObject({ revisionNo: 2, previousStatus: "ended" });
    expect(service.contracts.get(contract.id).status).toBe("active");
  });

  test("refuses a contract not in force or ended, and a term out of order", () => {
    const { service, maintenance } = setup();
    const draft = service.contracts.save(maintenance({ status: "draft" }));
    const error = refusal(() =>
      service.contracts.renew(draft.id, { endsOn: "2027-12-31" })
    );
    expect(error.code).toBe("WRONG_STATUS");
    expect(error.details).toEqual({ reason: "renewalStatus", status: "draft" });
    expect(error.message).toBe("Sözleşme taslak; yenilenemez.");
    const contract = service.contracts.save(maintenance());
    expect(
      fieldsOf(() =>
        service.contracts.renew(contract.id, {
          startsOn: "2025-12-31",
          endsOn: "2027-12-31",
        })
      )
    ).toEqual({
      startsOn: "Sözleşmenin başlangıcından (2026-01-01) önce olamaz.",
    });
    expect(
      fieldsOf(() =>
        service.contracts.renew(contract.id, { endsOn: "2026-12-31" })
      )
    ).toEqual({ endsOn: F.endBeforeStart });
    expect(
      fieldsOf(() => service.contracts.renew(contract.id, {} as never))
    ).toEqual({ endsOn: F.required });
  });
});

describe("undoing a renewal", () => {
  test("restores the term it replaced, cancels the visits past it and plans them again on a new renewal", () => {
    const { service, maintenance, setDay } = setup();
    const contract = service.contracts.save(maintenance());
    service.scope.save({
      contractId: contract.id,
      subject: LIFT_A,
      serviceCode: "BAKIM",
      frequencyRule: monthly(),
    });
    const revision = service.contracts.renew(contract.id, {
      endsOn: "2027-12-31",
      increasePct2: 2000,
    });
    setDay("2026-12-01");
    service.visits.generate({ days: 60 });
    const restored = service.contracts.undoRenewal(revision.id);
    expect(restored).toMatchObject({
      termStartsOn: "2026-01-01",
      endsOn: "2026-12-31",
      amount: 100_000,
      status: "active",
    });
    const visits = service.visits.list({ contractId: contract.id });
    expect(visits.map((visit) => [visit.dueOn, visit.status])).toEqual([
      ["2026-12-15", "planned"],
      ["2027-01-15", "cancelled"],
    ]);
    expect(service.revisions.list(contract.id)).toEqual([]);
    // The same term renewed again brings the cancelled visit back, not a second one.
    service.contracts.renew(contract.id, { endsOn: "2027-12-31" });
    const again = service.visits.generate({ days: 60 });
    expect(again).toMatchObject({ existing: 1 });
    expect(again.created.map((visit) => [visit.id, visit.status])).toEqual([
      [visits[1]?.id, "planned"],
    ]);
  });

  test("only the latest renewal, never a draft", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(maintenance());
    const draft = service.revisions.addDraft({ contractId: contract.id });
    const error = refusal(() => service.contracts.undoRenewal(draft.id));
    expect([error.code, error.details?.reason]).toEqual([
      "BLOCKED",
      "notLatestRenewal",
    ]);
    const first = service.contracts.renew(contract.id, {
      endsOn: "2027-12-31",
    });
    const second = service.contracts.renew(contract.id, {
      endsOn: "2028-12-31",
    });
    expect(reasonOf(() => service.contracts.undoRenewal(first.id))).toBe(
      "notLatestRenewal"
    );
    expect(service.contracts.undoRenewal(second.id).endsOn).toBe("2027-12-31");
    expect(service.contracts.undoRenewal(first.id).endsOn).toBe("2026-12-31");
  });
});

describe("the expiry calendar", () => {
  test("contracts in force ending within the thresholds, the soonest first", () => {
    const { service, maintenance, beta } = setup();
    const soon = service.contracts.save(maintenance({ endsOn: "2026-12-12" }));
    const later = service.contracts.save(
      maintenance({ endsOn: "2027-03-12", kind: "corporate", accountId: beta })
    );
    service.contracts.save(maintenance({ endsOn: "2027-12-31" }));
    service.contracts.save(maintenance({ endsOn: "2026-11-11" }));
    service.contracts.save(
      maintenance({ endsOn: "2026-11-20", status: "draft" })
    );
    expect(
      service.contracts
        .expiring()
        .map(({ contract, remainingDays, threshold }) => [
          contract.id,
          remainingDays,
          threshold,
        ])
    ).toEqual([
      [soon.id, 30, 30],
      [later.id, 120, 180],
    ]);
    expect(
      service.contracts
        .expiring({ kind: "corporate" })
        .map((e) => e.contract.id)
    ).toEqual([later.id]);
    expect(
      service.contracts.expiring({ accountId: beta }).map((e) => e.contract.id)
    ).toEqual([later.id]);
    expect(
      service.contracts
        .expiring({ thresholds: [29], asOf: "2026-11-13" })
        .map((e) => [e.remainingDays, e.threshold])
    ).toEqual([[29, 29]]);
  });

  test("refuses thresholds that are not a list of days", () => {
    const { service } = setup();
    expect(
      fieldsOf(() => service.contracts.expiring({ thresholds: [] }))
    ).toEqual({ thresholds: F.invalidList });
    expect(
      fieldsOf(() => service.contracts.expiring({ thresholds: "30" as never }))
    ).toEqual({ thresholds: F.invalidList });
    expect(
      fieldsOf(() => service.contracts.expiring({ thresholds: [0] }))
    ).toEqual({ thresholds: "1 ile 3650 arasında bir tam sayı girin." });
  });
});

describe("the renewal scan", () => {
  test("opens a renewal obligation once, from the task day on; a renewal completes it and its undo opens it again", () => {
    const { service, maintenance } = setup();
    const due = service.contracts.save(
      maintenance({ renewalTaskDays: 49, responsibleUserId: USER })
    );
    const other = service.contracts.save(maintenance({ renewalTaskDays: 48 }));
    const first = service.contracts.scanRenewals();
    expect(first.existing).toEqual([]);
    expect(first.created).toMatchObject([
      {
        contractId: due.id,
        kind: "renewal",
        party: "us",
        title: "Sözleşme yenilemesi",
        dueOn: "2026-12-31",
        responsibleUserId: USER,
        state: "open",
      },
    ]);
    const second = service.contracts.scanRenewals("2026-11-12");
    expect(second.created).toEqual([]);
    expect(second.existing.map((each) => each.id)).toEqual([
      first.created[0]?.id,
    ]);
    expect(fieldsOf(() => service.contracts.scanRenewals("yarın"))).toEqual({
      asOf: F.invalidDate,
    });
    const obligationId = first.created[0]?.id as string;
    const revision = service.contracts.renew(due.id, { endsOn: "2027-12-31" });
    expect(service.obligations.get(obligationId)).toMatchObject({
      status: "done",
      doneOn: "2026-11-12",
      evidence: { type: "contract.revision", id: revision.id },
    });
    // The new end's renewal is opened by a later scan and goes with the renewal's undo.
    const later = service.contracts.scanRenewals("2027-11-30");
    expect(later.created.map((each) => [each.contractId, each.dueOn])).toEqual([
      [due.id, "2027-12-31"],
      [other.id, "2026-12-31"],
    ]);
    service.contracts.undoRenewal(revision.id);
    expect(service.obligations.get(obligationId)).toMatchObject({
      status: "open",
      doneOn: null,
      evidence: null,
    });
    expect(
      service.obligations
        .list({ kind: "renewal", contractId: due.id })
        .map((each) => each.dueOn)
    ).toEqual(["2026-12-31"]);
  });
});
