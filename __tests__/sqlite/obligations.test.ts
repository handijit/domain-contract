import { describe, expect, test } from "vitest";

import { CONTRACT_TEXTS } from "../../lib/index";
import {
  fieldsOf,
  FILE,
  MISSING,
  reasonOf,
  refusal,
  setup,
  TASK,
  USER,
} from "../support/contract";

const F = CONTRACT_TEXTS.fields;

describe("obligations", () => {
  test("added open, changed while open with its version, read with their state on a day", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(maintenance());
    const obligation = service.obligations.save({
      contractId: contract.id,
      kind: "insurance",
      party: "counterparty",
      title: "Sigorta poliçesini sun",
      dueOn: "2026-11-30",
      responsibleUserId: USER,
      note: "Yıllık",
    });
    expect(obligation).toMatchObject({
      kind: "insurance",
      party: "counterparty",
      status: "open",
      state: "open",
      recurrenceRule: null,
      evidence: null,
      task: null,
      previousId: null,
      note: "Yıllık",
    });
    expect(
      service.obligations.get(obligation.id, { asOf: "2026-12-01" }).state
    ).toBe("overdue");
    const changed = service.obligations.save({
      ...obligation,
      title: "Poliçe",
      dueOn: "2026-12-15",
    });
    expect(changed).toMatchObject({
      version: 2,
      title: "Poliçe",
      party: "counterparty",
    });
    expect(
      service.obligations.save({
        id: obligation.id,
        version: 2,
        contractId: contract.id,
        kind: "insurance",
        title: "Poliçe",
        dueOn: "2026-12-15",
      }).party
    ).toBe("us");
    const other = service.contracts.save(maintenance());
    expect(
      fieldsOf(() =>
        service.obligations.save({
          ...changed,
          contractId: other.id,
          version: 3,
        })
      )
    ).toEqual({ contractId: F.invalidValue });
    expect(
      fieldsOf(() =>
        service.obligations.save({
          contractId: contract.id,
          kind: "report",
          title: "Rapor",
          dueOn: "2026-12-01",
          recurrenceRule: { schema: 1, frequency: "fortnightly" },
        })
      )
    ).toHaveProperty("recurrenceRule");
    expect(
      reasonOf(() =>
        service.obligations.save({
          contractId: MISSING,
          kind: "report",
          title: "Rapor",
          dueOn: "2026-12-01",
        })
      )
    ).toBe("notFound");
  });

  test("completed with its evidence; a done one cannot change or complete again", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(maintenance());
    const obligation = service.obligations.save({
      contractId: contract.id,
      kind: "delivery",
      title: "Teslim",
      dueOn: "2026-11-20",
    });
    const { obligation: done, next } = service.obligations.complete(
      obligation.id,
      { on: "2026-11-18", evidence: FILE }
    );
    expect(done).toMatchObject({
      status: "done",
      state: "done",
      doneOn: "2026-11-18",
      evidence: FILE,
    });
    expect(next).toBeNull();
    const error = refusal(() => service.obligations.complete(obligation.id));
    expect([error.code, error.details]).toEqual([
      "WRONG_STATUS",
      { reason: "obligationStatus", status: "done" },
    ]);
    expect(error.message).toBe("Yükümlülük tamamlandı; bu işlem yapılamaz.");
    expect(
      reasonOf(() => service.obligations.save({ ...done, title: "x" }))
    ).toBe("obligationStatus");
    const plain = service.obligations.save({
      contractId: contract.id,
      kind: "other",
      title: "Diğer",
      dueOn: "2026-11-20",
    });
    expect(
      service.obligations.complete(plain.id, { evidence: null }).obligation
    ).toMatchObject({ doneOn: "2026-11-12", evidence: null });
    expect(
      refusal(() =>
        service.obligations.complete(obligation.id, {
          evidence: { type: "x" } as never,
        })
      ).code
    ).toBe("INVALID");
  });

  test("a recurring one opens its next occurrence, within the term in force", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(
      maintenance({ endsOn: "2027-03-31" })
    );
    const quarterly = {
      schema: 1,
      frequency: "monthly",
      interval: 3,
      start: "2026-03-31",
      monthDays: ["last"],
    };
    const report = service.obligations.save({
      contractId: contract.id,
      kind: "report",
      title: "Çeyrek raporu",
      dueOn: "2026-12-31",
      recurrenceRule: quarterly,
      responsibleUserId: USER,
      note: "Hizmet raporu",
    });
    const first = service.obligations.complete(report.id);
    expect(first.next).toMatchObject({
      kind: "report",
      title: "Çeyrek raporu",
      dueOn: "2027-03-31",
      status: "open",
      previousId: report.id,
      responsibleUserId: USER,
      note: "Hizmet raporu",
      recurrenceRule: { frequency: "monthly", interval: 3 },
    });
    // The last day of the term is still in it; the next quarter is past it.
    const second = service.obligations.complete(first.next?.id as string);
    expect(second.next).toBeNull();
    // A renewal moves the end: the next quarter is within the term again.
    service.contracts.renew(contract.id, { endsOn: "2028-03-31" });
    const again = service.obligations.save({
      contractId: contract.id,
      kind: "report",
      title: "Çeyrek raporu",
      dueOn: "2027-03-31",
      recurrenceRule: quarterly,
    });
    expect(service.obligations.complete(again.id).next?.dueOn).toBe(
      "2027-06-30"
    );
    // A rule that has ended opens nothing.
    const once = service.obligations.save({
      contractId: contract.id,
      kind: "payment",
      title: "Ödeme",
      dueOn: "2026-12-01",
      recurrenceRule: {
        schema: 1,
        frequency: "monthly",
        start: "2026-12-01",
        end: { count: 1 },
      },
    });
    expect(service.obligations.complete(once.id).next).toBeNull();
  });

  test("cancelled with a reason, followed by a task, listed by every filter", () => {
    const { service, maintenance } = setup();
    const a = service.contracts.save(maintenance());
    const b = service.contracts.save(maintenance());
    const late = service.obligations.save({
      contractId: a.id,
      kind: "payment",
      title: "Ödeme",
      dueOn: "2026-11-01",
      responsibleUserId: USER,
    });
    const soon = service.obligations.save({
      contractId: a.id,
      kind: "guarantee",
      title: "Teminat",
      dueOn: "2026-12-01",
    });
    const dropped = service.obligations.save({
      contractId: b.id,
      kind: "report",
      title: "Rapor",
      dueOn: "2026-11-15",
    });
    const finished = service.obligations.save({
      contractId: b.id,
      kind: "report",
      title: "Rapor 2",
      dueOn: "2026-11-16",
    });
    service.obligations.complete(finished.id);
    expect(
      fieldsOf(() => service.obligations.cancel(dropped.id, {} as never))
    ).toEqual({ reason: F.required });
    expect(
      service.obligations.cancel(dropped.id, { reason: "Gerek kalmadı" })
    ).toMatchObject({ status: "cancelled", cancelReason: "Gerek kalmadı" });
    expect(service.obligations.linkTask(soon.id, TASK).task).toEqual(TASK);
    expect(
      refusal(() => service.obligations.linkTask(soon.id, null as never)).code
    ).toBe("INVALID");
    const ids = (query: Parameters<typeof service.obligations.list>[0]) =>
      service.obligations.list(query).map((each) => each.id);
    expect(ids(undefined)).toEqual([late.id, dropped.id, finished.id, soon.id]);
    expect(ids({ contractId: a.id })).toEqual([late.id, soon.id]);
    expect(ids({ kind: "guarantee" })).toEqual([soon.id]);
    expect(ids({ responsibleUserId: USER })).toEqual([late.id]);
    expect(ids({ dueFrom: "2026-11-15", dueTo: "2026-11-30" })).toEqual([
      dropped.id,
      finished.id,
    ]);
    expect(ids({ state: "overdue" })).toEqual([late.id]);
    expect(ids({ state: "open" })).toEqual([soon.id]);
    expect(ids({ state: "open", asOf: "2026-10-01" })).toEqual([
      late.id,
      soon.id,
    ]);
    expect(ids({ state: "done" })).toEqual([finished.id]);
    expect(ids({ state: "cancelled" })).toEqual([dropped.id]);
    // A state that is no state filters nothing, also a name of Object's prototype.
    expect(ids({ state: "toString" as never })).toHaveLength(4);
    expect(service.obligations.list({ state: "overdue" })[0]?.state).toBe(
      "overdue"
    );
  });
});
