import { expect, test } from "vitest";

import { LIFT_A, LIFT_B, setup, SITE } from "../support/contract";

// Seeded random worlds: contracts with scope lines on random rules, renewals and their undo,
// status changes and visit runs over moving days. After every step the horizon is idempotent
// and every live planned visit lies within its contract's term.
const addDays = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

test("visit horizons stay once per occurrence and within the term over random worlds", () => {
  for (let world = 0; world < 24; world += 1) {
    let seed = 7 + world;
    const rnd = (): number =>
      (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
    const int = (lo: number, hi: number): number =>
      lo + Math.floor(rnd() * (hi - lo + 1));
    let today = addDays("2026-01-01", int(0, 300));
    const { service, maintenance, setDay, db } = setup(
      {},
      {
        start: Date.parse(`${today}T07:00:00.000Z`),
      }
    );
    const ids: string[] = [];
    for (let step = 0; step < 30; step += 1) {
      const pick = int(0, 6);
      const id = ids[int(0, ids.length - 1)];
      try {
        if (pick === 0 || id === undefined) {
          const startsOn = addDays("2025-06-01", int(0, 500));
          ids.push(
            service.contracts.save(
              maintenance({
                startsOn,
                endsOn: addDays(startsOn, int(30, 500)),
              })
            ).id
          );
        } else if (pick === 1)
          service.scope.save({
            contractId: id,
            subject: [LIFT_A, LIFT_B, SITE][int(0, 2)]!,
            serviceCode: "BAKIM",
            frequencyRule: {
              schema: 1,
              frequency: ["weekly", "monthly", "yearly"][int(0, 2)],
              start: addDays("2025-06-01", int(0, 300)),
              ...(rnd() < 0.5 ? { nonBusinessDay: { action: "forward" } } : {}),
            },
          });
        else if (pick === 2)
          service.contracts.renew(id, {
            endsOn: addDays(service.contracts.get(id).endsOn, int(30, 400)),
          });
        else if (pick === 3) {
          const [latest] = service.revisions
            .list(id)
            .filter((each) => each.kind === "renewal")
            .reverse();
          if (latest !== undefined) service.contracts.undoRenewal(latest.id);
        } else if (pick === 4)
          service.contracts.setStatus(id, {
            status: ["ended", "terminated", "not_renewed"][int(0, 2)]!,
            reason: "Neden",
            lostTo: "Rakip",
            version: service.contracts.get(id).version,
          });
        else if (pick === 5) {
          today = addDays(today, int(1, 40));
          setDay(today);
        }
      } catch (error) {
        expect(error).toHaveProperty("details.reason");
      }
      service.visits.generate({ days: int(1, 200) });
      expect(service.visits.generate({ days: 1 }).created).toEqual([]);
      const outside = db
        .prepare(
          `SELECT COUNT(*) AS n FROM contract_visit v JOIN contract_contract c ON c.id = v.contract_id
              WHERE v.deleted_at IS NULL AND v.status = 'planned' AND c.status = 'active'
                AND (v.planned_on < c.starts_on OR v.planned_on > c.ends_on)`
        )
        .get() as { n: number };
      expect(outside.n).toBe(0);
      const twice = db
        .prepare(
          `SELECT COUNT(*) AS n FROM (SELECT visit_key FROM contract_visit
              WHERE deleted_at IS NULL GROUP BY visit_key HAVING COUNT(*) > 1)`
        )
        .get() as { n: number };
      expect(twice.n).toBe(0);
    }
  }
}, 60_000);
