// The data process's entry: the module's tables (one schema step, `CONTRACT_MODULE` for an
// engine's migration chain) and the service over the host's data context. It loads where
// `node:sqlite` runs and reaches the pure entry by the package's published name.
export {
  CONTRACT_MODULE,
  CONTRACT_SCHEMA_SQL,
  CONTRACT_SCHEMA_STEPS,
  CONTRACT_SCHEMA_VERSION,
  contractSchemaVersion,
  migrateContractSchema,
} from "./sqlite/schema";
export type { MigrateContractOptions } from "./sqlite/schema";
export { createContractService } from "./sqlite/service";
export type {
  ContractServiceOptions,
  VisitCancelCause,
} from "./sqlite/context";
export type { SubjectMove, SubjectMover } from "./sqlite/subject-move";
export { CONTRACT_TABLES } from "./sqlite/tables";
