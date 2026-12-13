import { describe, expect, test } from "vitest";

import { CONTRACT_TEXTS } from "../../lib/index";
import {
  fieldsOf,
  FILE,
  MISSING,
  reasonOf,
  refusal,
  setup,
} from "../support/contract";

const F = CONTRACT_TEXTS.fields;

describe("draft revisions", () => {
  test("numbered under their contract, with a file, a sender and what changed", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(maintenance({ status: "draft" }));
    const first = service.revisions.addDraft({
      contractId: contract.id,
      revisedOn: "2026-11-01",
      sender: "counterparty",
      summary: "Madde 5 değişti",
      file: FILE,
    });
    expect(first).toMatchObject({
      revisionNo: 1,
      kind: "draft",
      revisedOn: "2026-11-01",
      sender: "counterparty",
      summary: "Madde 5 değişti",
      file: FILE,
      currency: "TRY",
      startsOn: null,
      previousStatus: null,
    });
    const second = service.revisions.addDraft({ contractId: contract.id });
    expect(second).toMatchObject({
      revisionNo: 2,
      revisedOn: "2026-11-12",
      sender: null,
      file: null,
    });
    const changed = service.revisions.update(second.id, {
      sender: "us",
      summary: "Bizim karşı teklifimiz",
      file: FILE,
      version: 1,
    });
    expect(changed).toMatchObject({
      version: 2,
      revisedOn: "2026-11-12",
      sender: "us",
      file: FILE,
    });
    expect(
      service.revisions.update(second.id, {
        revisedOn: "2026-11-10",
        version: 2,
      })
    ).toMatchObject({ revisedOn: "2026-11-10", sender: null, file: null });
    expect(service.revisions.get(first.id).summary).toBe("Madde 5 değişti");
    expect(
      fieldsOf(() => service.revisions.remove(first.id, undefined as never))
    ).toEqual({ version: F.required });
    service.revisions.remove(first.id, 1);
    expect(
      service.revisions.list(contract.id).map((each) => each.revisionNo)
    ).toEqual([2]);
    // The next number is one past the largest live one.
    expect(
      service.revisions.addDraft({ contractId: contract.id }).revisionNo
    ).toBe(3);
    service.revisions.remove(second.id, 3);
  });

  test("a renewal changes only through its undo; a missing contract or revision is not found", () => {
    const { service, maintenance } = setup();
    const contract = service.contracts.save(maintenance());
    const renewal = service.contracts.renew(contract.id, {
      endsOn: "2027-12-31",
    });
    const error = refusal(() =>
      service.revisions.update(renewal.id, { summary: "x", version: 1 })
    );
    expect([error.code, error.details?.reason]).toEqual([
      "BLOCKED",
      "renewalRevision",
    ]);
    expect(reasonOf(() => service.revisions.remove(renewal.id, 1))).toBe(
      "renewalRevision"
    );
    expect(
      reasonOf(() => service.revisions.addDraft({ contractId: MISSING }))
    ).toBe("notFound");
    expect(reasonOf(() => service.revisions.list(MISSING))).toBe("notFound");
    expect(fieldsOf(() => service.revisions.addDraft({} as never))).toEqual({
      contractId: F.required,
    });
    const draft = service.revisions.addDraft({ contractId: contract.id });
    expect(
      fieldsOf(() =>
        service.revisions.update(draft.id, { sender: "x", version: 1 } as never)
      )
    ).toEqual({ sender: F.invalidChoice });
  });
});
