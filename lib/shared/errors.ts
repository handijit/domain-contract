import { isServiceError, ServiceError } from "@handijitcom/data";
import type {
  FieldIssue,
  JsonValue,
  ServiceErrorOptions,
  ServiceFailure,
} from "@handijitcom/data";

import { fillText } from "./texts";
import type { ContractTexts } from "./texts";

/**
 * Why an operation was refused, in the refusal codes every package shares (ORTAK §10):
 *
 * - `INVALID`: an input to correct (`fields` names each field and what to do).
 * - `NOT_FOUND`: the record (a contract, a revision, a scope line, a visit, an obligation, the
 *   account) does not exist (any more).
 * - `CONFLICT`: another live contract has the number.
 * - `WRONG_STATUS`: the record's status does not take the operation: a move the status flow
 *   does not allow, a contract in force removed, one renewed that is not in force or ended, a
 *   visit or an obligation already settled.
 * - `BLOCKED`: something stands in the way: revisions lock the currency, only the latest
 *   renewal is undone, a renewal revision changes only through its undo.
 *
 * `details.reason` names the refusal (`ContractRefusal`). A stale `version` is data's
 * `VERSION_CONFLICT`.
 */
type ContractErrorCode =
  "INVALID" | "NOT_FOUND" | "CONFLICT" | "WRONG_STATUS" | "BLOCKED";

/** The code of each refusal (`details.reason`). */
const CONTRACT_REFUSAL_CODES = Object.freeze({
  invalid: "INVALID",
  notFound: "NOT_FOUND",
  accountNotFound: "NOT_FOUND",
  contractNoTaken: "CONFLICT",
  statusFlow: "WRONG_STATUS",
  contractInForce: "WRONG_STATUS",
  renewalStatus: "WRONG_STATUS",
  notTerminated: "WRONG_STATUS",
  visitStatus: "WRONG_STATUS",
  obligationStatus: "WRONG_STATUS",
  currencyLocked: "BLOCKED",
  notLatestRenewal: "BLOCKED",
  renewalRevision: "BLOCKED",
} as const satisfies Record<keyof ContractTexts["errors"], ContractErrorCode>);

/** The refusal behind an error, in its `details.reason`. */
type ContractRefusal = keyof typeof CONTRACT_REFUSAL_CODES;

/** The field errors of a form: field name to the sentence shown under it. */
type FieldErrors = Partial<Record<string, string>>;

/**
 * A refusal with a sentence for the user (`message`, Turkish by default, from the program's
 * texts), a `code` (ORTAK §10), the fields to correct and `details.reason`:
 * `@handijitcom/data`'s `ServiceError`, so the data process's bridge carries it to a screen with
 * its class, code, fields and details. A programmer's mistake is a `TypeError` instead.
 */
class ContractError extends ServiceError<ContractErrorCode> {
  constructor(
    message: string,
    code: ContractErrorCode,
    options: ServiceErrorOptions = {}
  ) {
    super(message, code, options);
    this.name = "ContractError";
  }
}

/** True for a `ContractError`, also one from another copy of this package or process. */
const isContractError = (value: unknown): value is ContractError =>
  isServiceError(value, "ContractError");

/** Whether a check found anything. */
const hasErrors = (errors: FieldErrors): boolean =>
  Object.values(errors).some((message) => message !== undefined);

/** A form's field errors as the issues a `ServiceError` carries, in the form's order. */
const toFieldIssues = (fields: FieldErrors): FieldIssue[] =>
  Object.entries(fields).flatMap(([field, message]) =>
    message === undefined ? [] : [{ field, message }]
  );

/** A refusal's issues as a form reads them: field name to its sentence (the first one wins). */
const fieldErrorsOf = (issues: readonly FieldIssue[]): FieldErrors => {
  const fields: FieldErrors = {};
  for (const { field, message } of issues) fields[field] ??= message;
  return fields;
};

/**
 * A `ContractError` for a refusal (`reason`, a sentence of `texts.errors`): its sentence with
 * the values filled in, the refusal's code, the fields to correct and `details.reason` beside
 * the given details.
 */
const contractError = (
  texts: ContractTexts,
  reason: ContractRefusal,
  values: Readonly<Record<string, string | number>> = {},
  {
    fields = {},
    details = {},
  }: {
    fields?: FieldErrors;
    details?: Readonly<Record<string, JsonValue>>;
  } = {}
): ContractError =>
  new ContractError(
    fillText(texts.errors[reason], values),
    CONTRACT_REFUSAL_CODES[reason],
    { fields: toFieldIssues(fields), details: { ...details, reason } }
  );

/** A `ContractError` rebuilt from a failure that crossed a process (data's client). */
const reviveContractError = (failure: ServiceFailure): ContractError =>
  new ContractError(failure.message, failure.code as ContractErrorCode, {
    fields: failure.fields,
    details: failure.details,
  });

export {
  CONTRACT_REFUSAL_CODES,
  ContractError,
  contractError,
  fieldErrorsOf,
  hasErrors,
  isContractError,
  reviveContractError,
  toFieldIssues,
};
export type { ContractErrorCode, ContractRefusal, FieldErrors };
