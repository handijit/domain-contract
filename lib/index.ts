// The pure entry: the module's lists, texts and errors, the checks of every input and the rules
// (status flow, term in force, last notice day, days left, expiry threshold, renewal amount,
// obligation state, visit holiday flag). It loads in every process and keeps no day rules of its
// own: `@handijitcom/date` counts the days, `@handijitcom/decimal` rounds the increase,
// `@handijitcom/tr-codes` knows the holidays and currencies, `@handijitcom/recurrence` checks the
// rules and `@handijitcom/data` gives its error class and id checks.
export {
  CALENDAR_KINDS,
  CONTRACT_KINDS,
  CONTRACT_RECORD_TYPES,
  CONTRACT_STATUSES,
  DEFAULT_EXPIRY_THRESHOLDS,
  DEFAULT_HORIZON_DAYS,
  MAX_AMOUNT,
  MAX_DATE,
  MAX_DAYS,
  MAX_HORIZON_DAYS,
  MAX_PCT2,
  MAX_PRICE,
  MAX_QUANTITY,
  MIN_DATE,
  MIN_PCT2,
  OBLIGATION_KINDS,
  OBLIGATION_STATES,
  OBLIGATION_STATUSES,
  PREPARATION_STATUSES,
  RENEWAL_TYPES,
  REVISION_KINDS,
  SIDES,
  SUBJECT_TYPES,
  VISIT_STATUSES,
} from "./shared/constants";
export {
  CONTRACT_REFUSAL_CODES,
  ContractError,
  contractError,
  fieldErrorsOf,
  hasErrors,
  isContractError,
  reviveContractError,
  toFieldIssues,
} from "./shared/errors";
export type {
  ContractErrorCode,
  ContractRefusal,
  FieldErrors,
} from "./shared/errors";
export {
  canMoveTo,
  effectiveTerms,
  expiryThreshold,
  holidayFlag,
  horizonEnd,
  isPreparation,
  lastNoticeDay,
  obligationState,
  remainingDays,
  renewalAmount,
  renewalTaskDay,
  STATUS_FLOW,
  termOn,
} from "./shared/rules";
export type { RenewalTerms, TermsBase } from "./shared/rules";
export { CONTRACT_TEXTS, fillText, mergeContractTexts } from "./shared/texts";
export type { ContractTextOverrides, ContractTexts } from "./shared/texts";
export {
  checker,
  fieldsOf,
  validateContractInput,
  validateGenerateInput,
  validateObligationInput,
  validateRenewInput,
  validateRevisionInput,
  validateScopeLineInput,
} from "./shared/validation";
export type {
  Checked,
  Checker,
  ContractValue,
  GenerateValue,
  ObligationValue,
  RenewValue,
  RevisionValue,
  ScopeLineValue,
} from "./shared/validation";
export type * from "./types/api";
export type * from "./types/ids";
export type * from "./types/model";
