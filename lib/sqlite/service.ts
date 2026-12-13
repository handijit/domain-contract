import type { DataContext } from "@handijitcom/data/sqlite";

import type { ContractService } from "@handijitcom/domain-contract";

import { createContext } from "./context";
import type { ContractServiceOptions } from "./context";
import { createContracts } from "./contracts";
import { createObligations } from "./obligations";
import { createCalendar, createCoverage } from "./queries";
import { createRevisions } from "./revisions";
import { createScope } from "./scope";
import { createVisits } from "./visits";

/**
 * The contract service over the host's data context (the data process): contracts, revisions,
 * scope lines, visits, obligations, the coverage check and the calendar. Every write runs in one
 * transaction (data's savepoints, so it nests in the host's own) and is journaled by data's
 * record store. `migrateContractSchema` must have run.
 */
const createContractService = (
  data: DataContext,
  options: ContractServiceOptions = {}
): ContractService => {
  const context = createContext(data, options);
  return {
    contracts: createContracts(context),
    revisions: createRevisions(context),
    scope: createScope(context),
    visits: createVisits(context),
    obligations: createObligations(context),
    coverage: createCoverage(context),
    calendar: createCalendar(context),
  };
};

export { createContractService };
