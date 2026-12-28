import type {
  CalendarItem,
  CalendarKind,
  Contract,
  ContractStatus,
  Coverage,
  ExpiringContract,
  Obligation,
  ObligationCompletion,
  ObligationKind,
  ObligationState,
  Ref,
  RenewalScan,
  Revision,
  ScopeLine,
  Visit,
  VisitGeneration,
  VisitStatus,
} from "./model";

// The inputs arrive from a screen through the data process's bridge, so every field is checked
// at run time: the types below say what a well-formed call passes, `unknown` where the check
// itself decides (a rule).

/** A contract to add (no `id`) or change (`id` and its current `version`). */
type ContractInput = {
  id?: string;
  /** Required with `id`: the optimistic lock. */
  version?: number;
  contractNo?: string | null;
  title?: string | null;
  /** `maintenance`, `corporate` or `safekeeping`. */
  kind: string;
  /** The customer's account (`party_account`). */
  accountId: string;
  responsibleUserId?: string | null;
  currency: string;
  amount?: number | null;
  paymentTerms?: string | null;
  startsOn: string;
  endsOn: string;
  /** Default `none`. */
  renewalType?: string;
  noticeDays?: number | null;
  renewalTaskDays: number;
  increasePct2?: number | null;
  scopeNote?: string | null;
  outOfScopeNote?: string | null;
  /** Only when adding (an imported contract may be in force already); default `draft`. */
  status?: string;
  note?: string | null;
};

/** Which contracts to list; every condition left out matches all. */
type ContractQuery = {
  status?: ContractStatus | readonly ContractStatus[];
  kind?: string;
  accountId?: string;
  responsibleUserId?: string;
  /** Words in the number or the title. */
  search?: string;
  /** The day the term in force and the days left are read for; default today. */
  asOf?: string;
};

/** A status change. */
type StatusInput = {
  status: string;
  /** The day it was terminated (feshedildi); default today. */
  on?: string;
  /** Kept with a termination when given; required to mark as not renewed. */
  reason?: string;
  /** The firm it was lost to; required to mark as not renewed. */
  lostTo?: string;
  version: number;
};

/** A renewal: a new term, and its amount or the increase over the amount in force. */
type RenewInput = {
  /** Default the day after the end in force. */
  startsOn?: string;
  endsOn: string;
  /** The new amount; default the amount in force increased by `increasePct2`. */
  amount?: number | null;
  /** Default the contract's increase, else none. */
  increasePct2?: number | null;
  /** Default today. */
  revisedOn?: string;
  summary?: string | null;
  file?: Ref | null;
};

/** The contracts ending soon. */
type ExpiringQuery = {
  asOf?: string;
  /** Default 180, 90, 60 and 30 days. */
  thresholds?: readonly number[];
  kind?: string;
  accountId?: string;
};

/** A draft revision to add. */
type DraftRevisionInput = {
  contractId: string;
  /** Default today. */
  revisedOn?: string;
  sender?: string | null;
  summary?: string | null;
  file?: Ref | null;
};

/** A draft revision's fields to change. */
type RevisionPatch = {
  revisedOn?: string;
  sender?: string | null;
  summary?: string | null;
  file?: Ref | null;
  version: number;
};

/** A scope line to add or change. */
type ScopeLineInput = {
  id?: string;
  /** Required with `id`. */
  version?: number;
  contractId: string;
  /** A location (`party.location`) or an object (`asset.object`). */
  subject: Ref;
  serviceCode: string;
  description?: string | null;
  frequencyRule?: unknown;
  quantity?: number | null;
  unitPrice?: number | null;
  note?: string | null;
};

/** A visit run: the horizon from a day, for every contract in force or one. */
type VisitGenerateInput = {
  /** Default today. */
  from?: string;
  /** Default 90. */
  days?: number;
  contractId?: string;
};

/** Which visits to list. */
type VisitQuery = {
  contractId?: string;
  scopeLineId?: string;
  status?: VisitStatus;
  /** Due on or after this day. */
  from?: string;
  /** Due on or before this day. */
  to?: string;
};

/** An obligation to add or change (an open one). */
type ObligationInput = {
  id?: string;
  /** Required with `id`. */
  version?: number;
  contractId: string;
  kind: string;
  /** Default `us`. */
  party?: string;
  title: string;
  dueOn: string;
  recurrenceRule?: unknown;
  responsibleUserId?: string | null;
  note?: string | null;
};

/** Which obligations to list. */
type ObligationQuery = {
  contractId?: string;
  kind?: ObligationKind;
  /** `overdue` selects open ones past their day on `asOf`. */
  state?: ObligationState;
  responsibleUserId?: string;
  /** Due on or after this day. */
  dueFrom?: string;
  /** Due on or before this day. */
  dueTo?: string;
  asOf?: string;
};

/** A coverage check: whose work, on what, for which service, on which day. */
type CoverageQuery = {
  accountId: string;
  subject?: Ref;
  serviceCode?: string;
  /** Default today. */
  on?: string;
};

/** A span of the calendar. */
type CalendarQuery = {
  from: string;
  to: string;
  contractId?: string;
  kinds?: readonly CalendarKind[];
};

type ContractsApi = {
  save: (input: ContractInput) => Contract;
  get: (id: string, options?: { asOf?: string }) => Contract;
  list: (query?: ContractQuery) => Contract[];
  /** Moves it along its status flow; not renewing needs a reason. */
  setStatus: (id: string, input: StatusInput) => Contract;
  /**
   * Takes a termination back: the contract is in force again and the visits the termination
   * cancelled are planned as they were. One cancelled by hand stays cancelled.
   */
  reopen: (id: string, version: number) => Contract;
  /** Not renewed (yenilenmedi): the reason and the firm it was lost to are required. */
  markLost: (
    id: string,
    input: { reason: string; lostTo: string; version: number }
  ) => Contract;
  /** Removes a contract that never came into force, with its own records. */
  remove: (id: string, version: number) => void;
  /** A new term: a renewal revision, the contract's term and amount moved on. */
  renew: (id: string, input: RenewInput) => Revision;
  /** Undoes the latest renewal: the contract gets back the term it replaced. */
  undoRenewal: (revisionId: string) => Contract;
  /** Contracts in force ending within the largest threshold, the soonest first. */
  expiring: (query?: ExpiringQuery) => ExpiringContract[];
  /**
   * Opens a renewal obligation, once per contract and end, for every contract in force whose
   * renewal task day has come (yenileme görev günü).
   */
  scanRenewals: (asOf?: string) => RenewalScan;
};

type RevisionsApi = {
  addDraft: (input: DraftRevisionInput) => Revision;
  update: (id: string, patch: RevisionPatch) => Revision;
  remove: (id: string, version: number) => void;
  get: (id: string) => Revision;
  list: (contractId: string) => Revision[];
};

type ScopeApi = {
  save: (input: ScopeLineInput) => ScopeLine;
  get: (id: string) => ScopeLine;
  list: (contractId: string) => ScopeLine[];
  /** Removes it; its planned visits after today are cancelled. */
  remove: (id: string, version: number) => void;
};

type VisitsApi = {
  /** Generates the horizon's visits, once per occurrence; a second run writes nothing. */
  generate: (input?: VisitGenerateInput) => VisitGeneration;
  get: (id: string) => Visit;
  list: (query?: VisitQuery) => Visit[];
  linkWorkOrder: (id: string, workOrder: Ref) => Visit;
  complete: (id: string, input?: { on?: string }) => Visit;
  miss: (id: string, input?: { reason?: string }) => Visit;
  cancel: (id: string, input: { reason: string }) => Visit;
};

type ObligationsApi = {
  save: (input: ObligationInput) => Obligation;
  get: (id: string, options?: { asOf?: string }) => Obligation;
  list: (query?: ObligationQuery) => Obligation[];
  /** Done; a recurring one opens its next occurrence within the term in force. */
  complete: (
    id: string,
    input?: { on?: string; evidence?: Ref | null }
  ) => ObligationCompletion;
  cancel: (id: string, input: { reason: string }) => Obligation;
  /** Records the task that follows it up (`domain-reminder`'s, made by the engine). */
  linkTask: (id: string, task: Ref) => Obligation;
};

/** The contract service over the host's data context. */
type ContractService = {
  contracts: ContractsApi;
  revisions: RevisionsApi;
  scope: ScopeApi;
  visits: VisitsApi;
  obligations: ObligationsApi;
  /** Whether work is covered by a contract in force (kapsam dışı uyarısı). */
  coverage: (query: CoverageQuery) => Coverage;
  /** End, notice, renewal and obligation dates over a span. */
  calendar: (query: CalendarQuery) => CalendarItem[];
};

export type {
  CalendarQuery,
  ContractInput,
  ContractQuery,
  ContractService,
  ContractsApi,
  CoverageQuery,
  DraftRevisionInput,
  ExpiringQuery,
  ObligationInput,
  ObligationQuery,
  ObligationsApi,
  RenewInput,
  RevisionPatch,
  RevisionsApi,
  ScopeApi,
  ScopeLineInput,
  StatusInput,
  VisitGenerateInput,
  VisitQuery,
  VisitsApi,
};
