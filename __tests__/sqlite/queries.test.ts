import { describe, expect, test } from "vitest";

import { CONTRACT_TEXTS } from "../../lib/index";
import { fieldsOf, LIFT_A, LIFT_B, setup } from "../support/contract";

const F = CONTRACT_TEXTS.fields;
const C = CONTRACT_TEXTS.coverage;

describe("the coverage check", () => {
  const world = () => {
    const env = setup();
    const contract = env.service.contracts.save(
      env.maintenance({ outOfScopeNote: "Parça ve kabin değişimi ücretlidir" })
    );
    const line = env.service.scope.save({
      contractId: contract.id,
      subject: LIFT_A,
      serviceCode: "BAKIM",
    });
    return { ...env, contract, line };
  };

  test("covered: the line, the contract's out-of-scope note and no warning", () => {
    const { service, contract, line, acme } = world();
    const answer = service.coverage({
      accountId: acme,
      subject: LIFT_A,
      serviceCode: "BAKIM",
    });
    expect(answer).toMatchObject({
      covered: true,
      reason: "covered",
      warning: null,
      outOfScopeNote: "Parça ve kabin değişimi ücretlidir",
    });
    expect(answer).not.toHaveProperty("responseMinutes");
    expect(answer.contract?.id).toBe(contract.id);
    expect(answer.line?.id).toBe(line.id);
    expect(
      service.coverage({ accountId: acme, subject: LIFT_A }).line?.id
    ).toBe(line.id);
  });

  test("an account with a contract in force and no lines is covered by the contract", () => {
    const { service, maintenance, acme } = setup();
    const contract = service.contracts.save(maintenance());
    const answer = service.coverage({ accountId: acme });
    expect(answer).toMatchObject({ covered: true, line: null });
    expect(answer.contract?.id).toBe(contract.id);
  });

  test("not covered: no contract, a subject outside it, a service outside it", () => {
    const { service, contract, maintenance, acme, beta } = world();
    expect(service.coverage({ accountId: beta, subject: LIFT_A })).toEqual({
      covered: false,
      reason: "no_contract",
      contract: null,
      line: null,
      warning: C.noContract,
      outOfScopeNote: null,
    });
    const outside = service.coverage({ accountId: acme, subject: LIFT_B });
    expect(outside).toMatchObject({
      covered: false,
      reason: "not_in_scope",
      warning: C.notInScope,
      outOfScopeNote: "Parça ve kabin değişimi ücretlidir",
      line: null,
    });
    expect(outside.contract?.id).toBe(contract.id);
    expect(
      service.coverage({
        accountId: acme,
        subject: LIFT_A,
        serviceCode: "MONTAJ",
      })
    ).toMatchObject({
      reason: "service_not_in_scope",
      warning:
        "“MONTAJ” hizmeti sözleşmenin kapsamında değil; iş kapsam dışı açılır.",
    });
    const bare = service.contracts.save(maintenance({ accountId: beta }));
    const noLines = service.coverage({ accountId: beta, serviceCode: "BAKIM" });
    expect(noLines.reason).toBe("service_not_in_scope");
    expect(noLines.contract?.id).toBe(bare.id);
  });

  test("only on a day within the term in force of a contract in force", () => {
    const { service, contract, acme } = world();
    const on = (day: string) =>
      service.coverage({ accountId: acme, subject: LIFT_A, on: day });
    expect(on("2027-01-01").reason).toBe("no_contract");
    expect(on("2025-12-31").reason).toBe("no_contract");
    expect(on("2026-12-31").reason).toBe("covered");
    // Renewed ahead: covered in the old term and in the new one.
    service.contracts.renew(contract.id, { endsOn: "2027-12-31" });
    expect(on("2026-11-12").covered).toBe(true);
    expect(on("2027-06-01").covered).toBe(true);
    expect(fieldsOf(() => service.coverage({} as never))).toEqual({
      accountId: F.required,
    });
  });
});

describe("the calendar", () => {
  test("end, notice, renewal and open obligations, in order", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(
      maintenance({
        kind: "corporate",
        startsOn: "2026-03-01",
        endsOn: "2027-02-28",
        noticeDays: 30,
        renewalType: "notice",
      })
    );
    const obligation = service.obligations.save({
      contractId: contract.id,
      kind: "insurance",
      title: "Poliçe",
      dueOn: "2026-12-15",
    });
    const done = service.obligations.save({
      contractId: contract.id,
      kind: "report",
      title: "Rapor",
      dueOn: "2026-12-20",
    });
    service.obligations.complete(done.id);
    const items = service.calendar({ from: "2026-09-01", to: "2027-03-31" });
    expect(items.map((item) => [item.on, item.kind])).toEqual([
      ["2026-12-15", "obligation"],
      ["2027-01-29", "notice"],
      ["2027-02-28", "end"],
      ["2027-03-01", "renewal"],
    ]);
    expect(items[0]).toMatchObject({
      contractId: contract.id,
      obligationId: obligation.id,
    });
    expect(
      service
        .calendar({
          from: "2026-09-01",
          to: "2027-03-31",
          contractId: contract.id,
          kinds: ["end", "renewal"],
        })
        .map((item) => item.on)
    ).toEqual(["2027-02-28", "2027-03-01"]);
    expect(service.calendar({ from: "2027-04-01", to: "2027-12-31" })).toEqual(
      []
    );
    // A contract that does not renew has no renewal day.
    const plain = service.contracts.save(maintenance({ status: "draft" }));
    expect(
      service
        .calendar({
          from: "2026-12-01",
          to: "2027-01-31",
          contractId: plain.id,
        })
        .map((item) => item.kind)
    ).toEqual(["end"]);
  });

  test("refuses a span out of order and kinds it does not know", () => {
    const { service } = setup();
    expect(
      fieldsOf(() => service.calendar({ from: "2026-12-01", to: "2026-11-01" }))
    ).toEqual({ to: F.endBeforeStart });
    expect(
      fieldsOf(() =>
        service.calendar({
          from: "2026-11-01",
          to: "2026-12-01",
          kinds: ["price_update"] as never,
        })
      )
    ).toEqual({ kinds: F.invalidChoice });
    expect(
      fieldsOf(() =>
        service.calendar({
          from: "2026-11-01",
          to: "2026-12-01",
          kinds: "end" as never,
        })
      )
    ).toEqual({ kinds: F.required });
    expect(fieldsOf(() => service.calendar({} as never))).toEqual({
      from: F.required,
      to: F.required,
    });
  });
});
