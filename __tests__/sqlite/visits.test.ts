import { describe, expect, test } from "vitest";

import { CONTRACT_TEXTS } from "../../lib/index";
import {
  fieldsOf,
  LIFT_A,
  LIFT_B,
  MISSING,
  monthly,
  reasonOf,
  refusal,
  setup,
  SITE,
  WORK_ORDER,
} from "../support/contract";

const F = CONTRACT_TEXTS.fields;

describe("scope lines", () => {
  test("keep the covered subject, the service, the rule canonical, the quantity and the price", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(maintenance());
    const line = service.scope.save({
      contractId: contract.id,
      subject: LIFT_A,
      serviceCode: "BAKIM",
      description: "Aylık bakım",
      frequencyRule: monthly("2026-01-15", {
        nonBusinessDay: { action: "forward" },
      }),
      quantity: 10_000,
      unitPrice: 1_000_000,
      note: "Makine dairesi anahtarı yönetimde",
    });
    expect(line).toMatchObject({
      contractId: contract.id,
      subject: LIFT_A,
      serviceCode: "BAKIM",
      description: "Aylık bakım",
      frequencyRule: {
        frequency: "monthly",
        nonBusinessDay: { action: "forward" },
      },
      quantity: 10_000,
      unitPrice: 1_000_000,
    });
    const bare = service.scope.save({
      contractId: contract.id,
      subject: SITE,
      serviceCode: "ACIL",
    });
    expect(bare).toMatchObject({
      subject: SITE,
      frequencyRule: null,
      quantity: null,
    });
    expect(service.scope.list(contract.id).map((each) => each.id)).toEqual([
      line.id,
      bare.id,
    ]);
    expect(service.scope.get(bare.id).serviceCode).toBe("ACIL");
    expect(
      service.scope.save({ ...bare, serviceCode: "ACIL-7/24", version: 1 })
        .serviceCode
    ).toBe("ACIL-7/24");
    const other = service.contracts.save(maintenance());
    expect(
      fieldsOf(() =>
        service.scope.save({
          id: bare.id,
          version: 2,
          contractId: other.id,
          subject: SITE,
          serviceCode: "X",
        })
      )
    ).toEqual({ contractId: F.invalidValue });
    expect(
      fieldsOf(() =>
        service.scope.save({
          contractId: contract.id,
          subject: SITE,
          serviceCode: "X",
          frequencyRule: { schema: 1, meter: "hour", every: 500, start: 0 },
        })
      )
    ).toEqual({ frequencyRule: F.meterRule });
    expect(reasonOf(() => service.scope.list(MISSING))).toBe("notFound");
  });

  test("a new rule clears the planned visits ahead that no work order took; a removed line cancels them", () => {
    const { service, maintenance, setDay } = setup();
    const contract = service.contracts.save(
      maintenance({ endsOn: "2027-12-31" })
    );
    const line = service.scope.save({
      contractId: contract.id,
      subject: LIFT_A,
      serviceCode: "BAKIM",
      frequencyRule: monthly("2026-01-12"),
    });
    const kept = service.scope.save({
      contractId: contract.id,
      subject: LIFT_B,
      serviceCode: "BAKIM",
      frequencyRule: monthly("2026-01-20"),
    });
    service.visits.generate({ days: 70 });
    const [today, december, january] = service.visits.list({
      scopeLineId: line.id,
    });
    expect(january?.dueOn).toBe("2027-01-12");
    service.visits.linkWorkOrder(december?.id as string, WORK_ORDER);
    // The same rule changes nothing; a new one removes what is ahead and free.
    service.scope.save({
      ...line,
      version: 1,
      frequencyRule: monthly("2026-01-12"),
    });
    service.scope.save({
      ...line,
      version: 1,
      frequencyRule: monthly("2026-01-25"),
    });
    expect(
      service.visits.list({ scopeLineId: line.id }).map((v) => v.id)
    ).toEqual([today?.id, december?.id]);
    expect(
      service.visits.generate({ days: 45 }).created.map((visit) => visit.dueOn)
    ).toEqual(["2026-11-25", "2026-12-25"]);
    setDay("2026-11-20");
    expect(
      fieldsOf(() => service.scope.remove(kept.id, undefined as never))
    ).toEqual({ version: F.required });
    service.scope.remove(kept.id, 1);
    expect(
      service.visits
        .list({ scopeLineId: kept.id })
        .map((visit) => [visit.dueOn, visit.status, visit.reason])
    ).toEqual([
      ["2026-11-20", "planned", null],
      ["2026-12-20", "cancelled", "Kapsam satırı silindi."],
      ["2027-01-20", "cancelled", "Kapsam satırı silindi."],
    ]);
    service.scope.remove(line.id, 2);
    expect(service.scope.list(contract.id)).toEqual([]);
  });
});

describe("generating visits", () => {
  test("90 days from today, once per occurrence, within the term, a moved day flagged", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(
      maintenance({ endsOn: "2027-03-31" })
    );
    const line = service.scope.save({
      contractId: contract.id,
      subject: LIFT_A,
      serviceCode: "BAKIM",
      frequencyRule: monthly("2026-01-15", {
        nonBusinessDay: { action: "forward" },
      }),
    });
    service.scope.save({
      contractId: contract.id,
      subject: LIFT_B,
      serviceCode: "ACIL",
    });
    const run = service.visits.generate();
    expect(run.from).toBe("2026-11-12");
    expect(run.to).toBe("2027-02-09");
    expect(run.existing).toBe(0);
    expect(
      run.created.map((visit) => [visit.plannedOn, visit.dueOn, visit.holiday])
    ).toEqual([
      ["2026-11-15", "2026-11-16", true],
      ["2026-12-15", "2026-12-15", false],
      ["2027-01-15", "2027-01-15", false],
    ]);
    expect(run.created[0]).toMatchObject({
      contractId: contract.id,
      scopeLineId: line.id,
      status: "planned",
      doneOn: null,
      workOrder: null,
      reason: null,
    });
    expect(run.created[0]?.occurrenceKey).toMatch(/\S/);
    const again = service.visits.generate({ contractId: contract.id });
    expect(again).toMatchObject({ created: [], existing: 3 });
  });

  test("only contracts in force, from their start and to their end; a public holiday kept is flagged", () => {
    const { service, maintenance } = setup();
    const future = service.contracts.save(
      maintenance({ startsOn: "2026-12-01", endsOn: "2027-12-31" })
    );
    const past = service.contracts.save(
      maintenance({ startsOn: "2025-01-01", endsOn: "2025-12-31" })
    );
    const draft = service.contracts.save(maintenance({ status: "draft" }));
    const yearly = service.contracts.save(
      maintenance({ endsOn: "2027-12-31" })
    );
    for (const contract of [future, past, draft])
      service.scope.save({
        contractId: contract.id,
        subject: LIFT_A,
        serviceCode: "BAKIM",
        frequencyRule: monthly(),
      });
    service.scope.save({
      contractId: yearly.id,
      subject: LIFT_B,
      serviceCode: "BAKIM",
      frequencyRule: { schema: 1, frequency: "yearly", start: "2026-01-01" },
    });
    const run = service.visits.generate({ from: "2026-11-12", days: 60 });
    expect(
      run.created.map((visit) => [visit.contractId, visit.dueOn, visit.holiday])
    ).toEqual([
      [future.id, "2026-12-15", false],
      [yearly.id, "2027-01-01", true],
    ]);
    expect(
      service.visits.generate({ from: "2026-11-12", days: 1 }).created
    ).toEqual([]);
    expect(fieldsOf(() => service.visits.generate({ days: 0 }))).toEqual({
      days: "1 ile 366 arasında bir tam sayı girin.",
    });
    expect(
      reasonOf(() => service.visits.generate({ contractId: MISSING }))
    ).toBe("notFound");
  });
});

describe("a visit's outcome", () => {
  test("linked to its work order, done, missed or cancelled, each from the right state", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(maintenance());
    service.scope.save({
      contractId: contract.id,
      subject: LIFT_A,
      serviceCode: "BAKIM",
      frequencyRule: { schema: 1, frequency: "weekly", start: "2026-11-02" },
    });
    const [a, b, c, d] = service.visits
      .generate({ days: 28 })
      .created.map((visit) => visit.id as string) as [
      string,
      string,
      string,
      string,
    ];
    expect(service.visits.linkWorkOrder(a, WORK_ORDER).workOrder).toEqual(
      WORK_ORDER
    );
    expect(
      refusal(() => service.visits.linkWorkOrder(a, { type: "x" } as never))
        .code
    ).toBe("INVALID");
    expect(service.visits.complete(a)).toMatchObject({
      status: "done",
      doneOn: "2026-11-12",
    });
    const error = refusal(() => service.visits.complete(a));
    expect([error.code, error.details?.reason]).toEqual([
      "WRONG_STATUS",
      "visitStatus",
    ]);
    expect(error.message).toBe("Ziyaret yapıldı; bu işlem yapılamaz.");
    expect(
      fieldsOf(() => service.visits.miss(b, { reason: 5 } as never))
    ).toHaveProperty("reason");
    expect(service.visits.miss(b, { reason: "Bina kapalı" })).toMatchObject({
      status: "missed",
      reason: "Bina kapalı",
    });
    // A missed visit made later is done after all.
    expect(service.visits.complete(b, { on: "2026-11-20" })).toMatchObject({
      status: "done",
      doneOn: "2026-11-20",
      reason: null,
    });
    expect(
      service.visits.cancel(c, { reason: "Müşteri istemedi" }).status
    ).toBe("cancelled");
    expect(reasonOf(() => service.visits.miss(c, { reason: "x" }))).toBe(
      "visitStatus"
    );
    expect(service.visits.get(d).status).toBe("planned");
    expect(
      service.visits.list({ status: "planned" }).map((visit) => visit.id)
    ).toEqual([d]);
    expect(
      service.visits
        .list({ from: "2026-11-19", to: "2026-12-01" })
        .map((visit) => visit.id)
    ).toEqual([b, c]);
    expect(fieldsOf(() => service.visits.complete(d, { on: "x" }))).toEqual({
      on: F.invalidDate,
    });
    // A visit cancelled by hand stays cancelled when the horizon runs again.
    expect(service.visits.generate({ days: 28 }).created).toEqual([]);
    // Why is said when somebody wants to say it.
    expect(service.visits.miss(d)).toMatchObject({
      status: "missed",
      reason: null,
    });
  });
});
