// The module's record ids: UUIDv7 text (ORTAK §3), branded so one kind of id is never passed
// where another is expected.

type Brand<T extends string> = string & { readonly __brand: T };

/** A contract (`contract_contract`). */
type ContractId = Brand<"ContractId">;
/** A revision of a contract: a draft exchanged or a renewal (`contract_revision`). */
type RevisionId = Brand<"ContractRevisionId">;
/** A scope line of a contract (`contract_scope_line`). */
type ScopeLineId = Brand<"ContractScopeLineId">;
/** A visit generated from a scope line (`contract_visit`). */
type VisitId = Brand<"ContractVisitId">;
/** An obligation of a contract (`contract_obligation`). */
type ObligationId = Brand<"ContractObligationId">;

export type { ContractId, ObligationId, RevisionId, ScopeLineId, VisitId };
