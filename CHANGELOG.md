# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.2.0] - 2026-12-28

### Added

- `contracts.reopen(id, version)` takes a termination back: the contract is in force again and the visits the
  termination cancelled are planned as they were. Refused for any other status (`notTerminated`).

### Changed

- A termination and a missed visit (`visits.miss`) need no reason.

## [1.1.0] - 2026-12-22

### Added

- `moveSubject(type, fromId, toId, reason?)`: when two cards become one, moves the contracts of
  the account inside the merge's transaction (`SubjectMover`, `SubjectMove`).

## [1.0.0] - 2026-12-14

First release under the `@handijitcom` scope: previously `@handijit/domain-contract` 0.1.1,
unpublished and used by no program, rebuilt for the service engine's `contract` module (wave 2).
The two entries are the same (`@handijitcom/domain-contract`, `/sqlite`). The archive source
(on the current `recurrence` and `tr-codes`) and this one were run side by side on about 20,000
random calls of the pure rules and checks and 60 random SQLite worlds (2,776 operations); with
the names below mapped they differ only in the deliberate changes listed here.

### Changed

- **Renamed** to `@handijitcom/domain-contract` on `@handijitcom/data` 2.1, `date` 1, `decimal` 1,
  `domain-party` 1.2, `recurrence` 1 and `tr-codes` 1.
- The customer is a `party_account` by foreign key (`accountId`); `CONTRACT_MODULE` runs after
  `party`.
- `kind` is `maintenance`, `corporate` or `safekeeping` (service engine §4.2); `endsOn` and
  `renewalTaskDays` are required; a scope line covers a `party.location` or an `asset.object`.
- Every id is a UUIDv7; a change (contract, scope line, obligation, draft revision, status
  change, removal) needs its `version`.
- Refusals use ORTAK §10's codes with `details.reason` (`CONTRACT_REFUSAL_CODES`).
- One schema step (`CONTRACT_SCHEMA_SQL`, `CONTRACT_MODULE`); a visit's `cancel_cause` is in it.
- Today is the company's time zone from `data_company` when no `timeZone` is given.

### Removed

- Amendments (ek protokol: `contract_amendment`, `amendments`, `validateAmendmentInput`) and the
  response and resolution targets of the coverage check (service engine Ek A: SLA saati).
- Visit compliance and the visits not made (`visits.compliance`, `compliancePct2`; Ek A:
  "ziyaret edilmeyenler").
- The price update rule and method and their calendar dates, confidentiality, the guarantee,
  the external reference (Ek A: izleme abone listesi), our role, department and the framework
  contract: none is in the engine's contract record.
- `program-tools`' contract gate (D10).

### Fixed

- An obligation list with a `state` that is a name of `Object.prototype` (`toString`) built
  broken SQL; it now filters nothing.
- A text mark named like an `Object.prototype` member (`{constructor}`) was filled with a
  function's source.
