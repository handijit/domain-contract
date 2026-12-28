# @handijitcom/domain-contract

> Formerly `@handijit/domain-contract` 0.1.1 (unpublished); see [Migrating](#migrating-from-handijitdomain-contract).

[![npm version](https://img.shields.io/npm/v/@handijitcom/domain-contract.svg)](https://www.npmjs.com/package/@handijitcom/domain-contract)
[![license](https://img.shields.io/npm/l/@handijitcom/domain-contract.svg)](./LICENSE)

The contracts of the Han Dijit service engine's `contract` module (bakım, kurumsal anlaşma and
saklama sözleşmesi), in plain TypeScript on `@handijitcom/data`'s contract layer: a customer's
**contract** with its term, period value, payment pattern, renewal type, notice and renewal task
days and increase rate; a **status flow** with termination and a lost renewal (reason and the
firm it was lost to); **draft and renewal revisions** with an undo; **scope lines** (a location
or an object, a service code, a `@handijitcom/recurrence` frequency rule with its holiday
behaviour, quantity and unit price); a **90-day visit horizon** generated once per occurrence
with a holiday flag; **obligations** with a recurrence, the **renewal scan**, the **coverage
check**, **expiring contracts** and a **dates calendar**.

- **On the data contract (ORTAK §2–§7).** `contract_` tables declared with their class, UUIDv7
  keys, `version`, ISO 8601 times and soft deletes, written through data's record store and
  journal. One schema step; `CONTRACT_MODULE` for an engine's migration chain.
- **References in the dependency's direction.** The customer is `@handijitcom/domain-party`'s
  `party_account` (foreign key); a covered location or object, a file, a task and a work order
  are polymorphic (`party.location`, `asset.object`, `attachment.document`, `reminder.task`,
  `workorder.work_order`).
- **Terms in force, never stored.** The contract's own columns are its latest term; a renewal
  revision keeps the term it replaced, so the term in force on any day (and its last notice day)
  is read back with the contract.
- **Once per occurrence.** A visit is keyed by its scope line and its occurrence's stable key, a
  renewal obligation by its contract and end: a second run writes nothing.
- **Refusals in ORTAK §10's codes** with the refusal in `details.reason`. No encrypted field
  (ORTAK §9).
- **Billing is elsewhere.** Accruals, instalments and invoices of a contract are
  `@handijitcom/domain-billing-schedule`'s and the engine's.

## Table of contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [Tables](#tables)
- [API reference](#api-reference)
- [Semantics](#semantics)
- [Errors](#errors)
- [Merged cards](#merged-cards)
- [Contributing](#contributing)
- [Releasing](#releasing)
- [Migrating from @handijit/domain-contract](#migrating-from-handijitdomain-contract)
- [License](#license)

## Requirements

- Node.js 24 or later (`node:sqlite`); in a program, the data process of Electron.
- Peers: `@handijitcom/data` 2.1 (ids, tables, record store, service error),
  `@handijitcom/date` 1 (day arithmetic, the company's today), `@handijitcom/decimal` 1 (the
  increase on an amount), `@handijitcom/domain-party` 1.2 (the accounts it references),
  `@handijitcom/recurrence` 1 (frequency and obligation rules) and `@handijitcom/tr-codes` 1
  (currency codes, the public-holiday calendar).

## Installation

```sh
npm install @handijitcom/domain-contract @handijitcom/data @handijitcom/date @handijitcom/decimal @handijitcom/domain-party @handijitcom/recurrence @handijitcom/tr-codes
```

## Quick start

```ts
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import {
  createPartyStore,
  migratePartySchema,
} from "@handijitcom/domain-party/sqlite";
import {
  createContractService,
  migrateContractSchema,
} from "@handijitcom/domain-contract/sqlite";

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migratePartySchema(db);
migrateContractSchema(db);
// The file's clock, fixed at 12 November 2026 so the example reads the same any day.
const data = createDataContext(db, {
  now: () => Date.parse("2026-11-12T07:00:00.000Z"),
});
const party = createPartyStore(data);
const contracts = createContractService(data);

const accountId = party.accounts.ensure(
  party.contacts.save({ kind: "customer", name: "Acme Yönetim" }).id
).id;
const contract = contracts.contracts.save({
  kind: "maintenance",
  accountId,
  currency: "TRY",
  amount: 100_000, // 1 000,00 TL per period
  startsOn: "2026-01-01",
  endsOn: "2026-12-31",
  renewalTaskDays: 60,
  noticeDays: 30,
  increasePct2: 1250, // 12,5 %
  status: "active",
});
contracts.scope.save({
  contractId: contract.id,
  subject: { type: "asset.object", id: "0193a3c4-7e21-7a3b-9c4d-00000000a001" },
  serviceCode: "BAKIM",
  frequencyRule: {
    schema: 1,
    frequency: "monthly",
    start: "2026-01-15",
    nonBusinessDay: { action: "forward" },
  },
});

// 90 days from today, once per occurrence, up to the contract's end.
const run = contracts.visits.generate();
run.created.map((visit) => [visit.dueOn, visit.holiday]);
// [["2026-11-16", true], ["2026-12-15", false]]: the 15th of November is a Sunday
contracts.visits.generate().created.length; // 0: a second run writes nothing

contracts.contracts.scanRenewals().created[0]?.dueOn; // "2026-12-31" (60 days before the end)
const renewal = contracts.contracts.renew(contract.id, {
  endsOn: "2027-12-31",
});
renewal.amount; // 112_500: the increase on the amount in force
```

## Tables

| Table                 | Class     | What                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `contract_contract`   | main      | Account (`party_account`), kind (`maintenance`, `corporate`, `safekeeping`), number (unique, folded key), title, responsible user, currency, period value, payment pattern, first start, latest term (`term_starts_on`–`ends_on`), renewal type, notice days, renewal task days, increase (`Pct2`), scope and out-of-scope notes, status, termination day and reason, lost reason and competitor |
| `contract_revision`   | main      | `revision_no` within its contract; a draft (sender, summary, file) or a renewal (new term and amount, the increase, the term it replaced)                                                                                                                                                                                                                                                        |
| `contract_scope_line` | main      | Location or object covered, service code, frequency rule (JSON, holiday behaviour inside), quantity (`Qty4`), unit price (`Price4`)                                                                                                                                                                                                                                                              |
| `contract_visit`      | main      | Scope line's occurrence (`visit_key` unique among live visits), planned and due day, holiday flag, status, done day, work order, reason, the service's cancel cause                                                                                                                                                                                                                              |
| `contract_obligation` | main      | Kind, owing side, title, due day, recurrence rule, responsible user, status, evidence, follow-up task, the one it followed, `obligation_key` (renewal per end, next occurrence)                                                                                                                                                                                                                  |
| `contract_schema`     | auxiliary | The module's schema version                                                                                                                                                                                                                                                                                                                                                                      |

## API reference

### Pure (`@handijitcom/domain-contract`)

- Lists: `CONTRACT_KINDS`, `CONTRACT_STATUSES`, `PREPARATION_STATUSES`, `RENEWAL_TYPES`,
  `SIDES`, `REVISION_KINDS`, `OBLIGATION_KINDS`, `OBLIGATION_STATUSES`, `OBLIGATION_STATES`,
  `VISIT_STATUSES`, `SUBJECT_TYPES`, `CALENDAR_KINDS`, `CONTRACT_RECORD_TYPES`, the limits
  (`DEFAULT_HORIZON_DAYS` 90, `MAX_HORIZON_DAYS` 366, `DEFAULT_EXPIRY_THRESHOLDS`, `MAX_*`,
  `MIN_*`).
- Rules: `STATUS_FLOW`, `canMoveTo`, `isPreparation`, `termOn`, `effectiveTerms`,
  `lastNoticeDay`, `remainingDays`, `expiryThreshold`, `renewalAmount`, `renewalTaskDay`,
  `obligationState`, `horizonEnd`, `holidayFlag`.
- Checks: `checker`, `fieldsOf`, `validateContractInput`, `validateRenewInput`,
  `validateRevisionInput`, `validateScopeLineInput`, `validateObligationInput`,
  `validateGenerateInput`.
- Texts and errors: `CONTRACT_TEXTS`, `mergeContractTexts`, `fillText`, `ContractError`,
  `contractError`, `isContractError`, `reviveContractError`, `CONTRACT_REFUSAL_CODES`,
  `hasErrors`, `toFieldIssues`, `fieldErrorsOf`.
- Types: `Contract`, `Revision`, `ScopeLine`, `Visit`, `Obligation`, `Coverage`,
  `CalendarItem`, `ExpiringContract`, `ContractService` and the inputs.

### SQLite (`@handijitcom/domain-contract/sqlite`)

- `migrateContractSchema(db, { transaction? })`, `contractSchemaVersion(db)`,
  `CONTRACT_SCHEMA_SQL`, `CONTRACT_SCHEMA_STEPS`, `CONTRACT_SCHEMA_VERSION`, `CONTRACT_TABLES`,
  `CONTRACT_MODULE` (`{ name: "contract", layer: "domain", tables, steps, after: ["party"] }`).
- `createContractService(data, { timeZone?, texts? })`:
  - `contracts`: `save`, `get`, `list`, `setStatus`, `reopen`, `markLost`, `remove`, `renew`,
    `undoRenewal`, `expiring`, `scanRenewals`.
  - `revisions`: `addDraft`, `update`, `remove`, `get`, `list`.
  - `scope`: `save`, `get`, `list`, `remove`.
  - `visits`: `generate`, `get`, `list`, `linkWorkOrder`, `complete`, `miss`, `cancel`.
  - `obligations`: `save`, `get`, `list`, `complete`, `cancel`, `linkTask`.
  - `coverage({ accountId, subject?, serviceCode?, on? })`,
    `calendar({ from, to, contractId?, kinds? })`.

## Semantics

- **Today** is the company's (`timeZone`, else `data_company.time_zone`, else
  `Europe/Istanbul`).
- **A change needs its `version`** (contract, scope line, obligation, draft revision, a status
  change and a removal); a stale one is data's `VERSION_CONFLICT`.
- **Status flow:** the preparation statuses (`draft`, `negotiation`, `approval`, `signing`) move
  among each other and into `active`; `active` goes to `ended`, `terminated` (day, a reason if given) or
  `not_renewed` (reason and the firm it was lost to, also `markLost`); `ended` may still be
  marked lost. A closing contract cancels its planned visits after its day (terminated), after
  today (ended) or after its end (not renewed). `reopen` takes a termination back: `active` again,
  the visits it cancelled planned as they were. Only a contract never in force is removed, with
  its own records.
- **Renewal:** a contract in force or ended gets a new term (default from the day after its
  end), its amount the amount in force plus the increase (given, else the contract's), rounded
  half away from zero once; it is `active` again. A renewal ahead leaves the current term in
  force until the new one starts. It completes the open renewal obligations of the ends before
  it (the revision is their evidence). `undoRenewal` (the latest only) restores the replaced
  term, cancels the visits past it and reopens what it completed; a renewal that brings the term
  back plans those visits again.
- **Visits:** `generate({ from?, days? = 90, contractId? })` walks every contract in force,
  within its start and end, over every scope line with a rule; an occurrence moved off a weekend
  or a holiday, or due on a public holiday, is flagged. A visit cancelled by hand, or with a
  work order, stays as it is. A new rule on a scope line removes its planned visits ahead that
  no work order took; a removed scope line cancels them.
- **Obligations:** a recurring one opens its next occurrence when completed, if the term in
  force on that day reaches it. The renewal scan opens one renewal obligation per contract and
  end from the renewal task day on.
- **Coverage:** a contract in force of the account on the day, a scope line for the subject and
  one for the service; the answer carries the contract's out-of-scope note and a warning when
  not covered.

## Errors

Every refusal is a `ContractError` (`@handijitcom/data`'s `ServiceError`) with a Turkish
sentence, an ORTAK §10 code and `details.reason`:

| Code           | Reasons                                                                             |
| -------------- | ----------------------------------------------------------------------------------- |
| `INVALID`      | `invalid` (`fields` lists each field)                                               |
| `NOT_FOUND`    | `notFound` (`details.record`), `accountNotFound`                                    |
| `CONFLICT`     | `contractNoTaken`                                                                   |
| `WRONG_STATUS` | `statusFlow`, `contractInForce`, `renewalStatus`, `visitStatus`, `obligationStatus` |
| `BLOCKED`      | `currencyLocked`, `notLatestRenewal`, `renewalRevision`                             |

## Merged cards

When two cards become one, `moveSubject(type, fromId, toId, reason?)` moves the contracts of the
account. Call it from domain-party's hooks, inside the merge's transaction; a merge refused later
takes everything back.

```ts
const party = createPartyStore(data, {
  onContactMerge: (from, to) => {
    service.moveSubject("party.contact", from, to);
  },
  onAccountMerge: (from, to) => {
    service.moveSubject("party.account", from, to);
  },
});
```

It answers `{ moved, merged }`; each moved row is journaled and keeps its version.

## Contributing

```sh
npm ci
npm run verify   # lint, architecture, typecheck, tests (100 %), build, build checks, size, publint, attw, smoke
```

## Releasing

A push to `master` with a version not yet on npm publishes it with provenance, tags it and
creates the GitHub Release from this package's `CHANGELOG.md`.

## Migrating from @handijit/domain-contract

- The counterparty is `accountId` (a `party_account`), not a `party` reference; filters and the
  coverage check take `accountId`.
- `kind` is one of `maintenance`, `corporate`, `safekeeping`; `endsOn` and `renewalTaskDays` are
  required; a scope line's `subject` (a `party.location` or an `asset.object`) is required.
- Every id is a UUIDv7; a change needs its `version`.
- Refusal codes are ORTAK §10's; the old code is `details.reason` in camelCase.
- Removed: amendments (ek protokol), response and resolution targets, the price update rule and
  its calendar dates, confidentiality, the guarantee, the external reference, our role,
  department, the framework contract and visit compliance.

## License

[MIT](./LICENSE)
