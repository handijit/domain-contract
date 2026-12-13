import { isCalendarDate, isId } from "@handijitcom/data";
import { checkRule, parseRule } from "@handijitcom/recurrence";
import type { CalendarRule } from "@handijitcom/recurrence";
import { isCurrencyCode } from "@handijitcom/tr-codes";

import type {
  ContractKind,
  ContractStatus,
  ObligationKind,
  Ref,
  RenewalType,
  Side,
  Subject,
} from "../types/model";
import {
  CONTRACT_KINDS,
  CONTRACT_STATUSES,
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
  RENEWAL_TYPES,
  SIDES,
  SUBJECT_TYPES,
} from "./constants";
import type { FieldErrors } from "./errors";
import { fillText } from "./texts";
import type { ContractTexts } from "./texts";

// The checks of every input, as a form shows them: each field's first problem, in the form's
// words. A wrong type (a number where text goes, a missing object) is a field error too, never a
// crash: the inputs arrive from a screen through the data process's bridge.

/** A polymorphic type value: `<package short name>.<entity>` (ORTAK §2). */
const TYPE_PATTERN = /^[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$/;
/** The longest short text (a number, a code word), title and note. */
const MAX_SHORT = 60;
const MAX_TITLE = 200;
const MAX_NOTE = 2000;

/** The statuses a contract may be added in: an imported one may be in force or ended. */
const STATUSES_AT_ADD: readonly ContractStatus[] = CONTRACT_STATUSES.filter(
  (status) => status !== "terminated" && status !== "not_renewed"
);

/** The fields of an input that may not be an object at all. */
const fieldsOf = (input: unknown): Record<string, unknown> =>
  typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};

/** A checked input: the clean values (`null` where a field is wrong) and the field errors. */
type Checked<T> = { value: T; errors: FieldErrors };

/** The checks of one input (`checker`). */
type Checker = {
  readonly errors: FieldErrors;
  note: (field: string, message: string) => null;
  text: (
    field: string,
    value: unknown,
    options?: { required?: boolean; max?: number }
  ) => string | null;
  date: (
    field: string,
    value: unknown,
    options?: { required?: boolean }
  ) => string | null;
  whole: (
    field: string,
    value: unknown,
    options?: { min?: number; max?: number; required?: boolean }
  ) => number | null;
  id: (
    field: string,
    value: unknown,
    options?: { required?: boolean }
  ) => string | null;
  ref: (
    field: string,
    value: unknown,
    options?: { required?: boolean }
  ) => Ref | null;
  choice: <T extends string>(
    field: string,
    value: unknown,
    choices: readonly T[],
    fallback?: T
  ) => T | null;
  currency: (field: string, value: unknown) => string | null;
  rule: (field: string, value: unknown) => CalendarRule | null;
  version: (
    field: string,
    value: unknown,
    options?: { required?: boolean }
  ) => number | null;
};

/** The checks of one input: each returns the clean value, or `null` after noting the problem. */
const checker = (texts: ContractTexts): Checker => {
  const f = texts.fields;
  const errors: FieldErrors = {};
  const note = (field: string, message: string): null => {
    errors[field] ??= message;
    return null;
  };
  const absent = (value: unknown): boolean =>
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "");

  const text: Checker["text"] = (
    field,
    value,
    { required = false, max = MAX_NOTE } = {}
  ) => {
    if (absent(value)) return required ? note(field, f.required) : null;
    if (typeof value !== "string") return note(field, f.invalidValue);
    const clean = value.trim();
    if (clean.length > max) return note(field, fillText(f.tooLong, { max }));
    return clean;
  };
  const date: Checker["date"] = (field, value, { required = false } = {}) => {
    if (absent(value)) return required ? note(field, f.required) : null;
    return isCalendarDate(value) && value >= MIN_DATE && value <= MAX_DATE
      ? value
      : note(field, f.invalidDate);
  };
  const whole: Checker["whole"] = (
    field,
    value,
    { min = 0, max = MAX_DAYS, required = false } = {}
  ) => {
    if (value === undefined || value === null)
      return required ? note(field, f.required) : null;
    return typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= min &&
      value <= max
      ? value
      : note(field, fillText(f.wholeNumber, { min, max }));
  };
  const id: Checker["id"] = (field, value, { required = true } = {}) => {
    if (absent(value)) return required ? note(field, f.required) : null;
    return isId(value) ? value : note(field, f.invalidId);
  };
  const ref: Checker["ref"] = (field, value, { required = false } = {}) => {
    if (!required && (value === undefined || value === null)) return null;
    const fields = fieldsOf(value);
    const type = text(`${field}.type`, fields.type, {
      required: true,
      max: MAX_SHORT,
    });
    const refId = id(`${field}.id`, fields.id);
    if (type !== null && !TYPE_PATTERN.test(type))
      return note(`${field}.type`, f.invalidType);
    return type === null || refId === null ? null : { type, id: refId };
  };
  const choice: Checker["choice"] = (field, value, choices, fallback) => {
    if (absent(value))
      return fallback === undefined ? note(field, f.required) : fallback;
    return (choices as readonly unknown[]).includes(value)
      ? (value as (typeof choices)[number])
      : note(field, f.invalidChoice);
  };
  const currency: Checker["currency"] = (field, value) => {
    if (absent(value)) return note(field, f.required);
    return isCurrencyCode(value) ? value : note(field, f.invalidCurrency);
  };
  const rule: Checker["rule"] = (field, value) => {
    if (value === undefined || value === null) return null;
    const issue = checkRule(value)[0];
    if (issue !== undefined) return note(field, issue.message);
    if ((value as { meter?: unknown }).meter !== undefined)
      return note(field, f.meterRule);
    return parseRule(value) as CalendarRule;
  };
  const version: Checker["version"] = (
    field,
    value,
    { required = false } = {}
  ) => whole(field, value, { min: 1, max: Number.MAX_SAFE_INTEGER, required });
  return {
    errors,
    note,
    text,
    date,
    whole,
    id,
    ref,
    choice,
    currency,
    rule,
    version,
  };
};

type ContractValue = {
  id: string | null;
  version: number | null;
  contractNo: string | null;
  title: string | null;
  kind: ContractKind | null;
  accountId: string | null;
  responsibleUserId: string | null;
  currency: string | null;
  amount: number | null;
  paymentTerms: string | null;
  startsOn: string | null;
  endsOn: string | null;
  renewalType: RenewalType | null;
  noticeDays: number | null;
  renewalTaskDays: number | null;
  increasePct2: number | null;
  scopeNote: string | null;
  outOfScopeNote: string | null;
  status: ContractStatus | null;
  note: string | null;
};

/** A contract to save, checked and cleaned; a change needs its `version`. */
const validateContractInput = (
  texts: ContractTexts,
  input: unknown
): Checked<ContractValue> => {
  const x = fieldsOf(input);
  const c = checker(texts);
  const id = c.id("id", x.id, { required: false });
  const value: ContractValue = {
    id,
    version: c.version("version", x.version, {
      required: x.id !== undefined && x.id !== null,
    }),
    contractNo: c.text("contractNo", x.contractNo, { max: MAX_SHORT }),
    title: c.text("title", x.title, { max: MAX_TITLE }),
    kind: c.choice("kind", x.kind, CONTRACT_KINDS),
    accountId: c.id("accountId", x.accountId),
    responsibleUserId: c.id("responsibleUserId", x.responsibleUserId, {
      required: false,
    }),
    currency: c.currency("currency", x.currency),
    amount: c.whole("amount", x.amount, { max: MAX_AMOUNT }),
    paymentTerms: c.text("paymentTerms", x.paymentTerms, { max: MAX_SHORT }),
    startsOn: c.date("startsOn", x.startsOn, { required: true }),
    endsOn: c.date("endsOn", x.endsOn, { required: true }),
    renewalType: c.choice("renewalType", x.renewalType, RENEWAL_TYPES, "none"),
    noticeDays: c.whole("noticeDays", x.noticeDays),
    renewalTaskDays: c.whole("renewalTaskDays", x.renewalTaskDays, {
      required: true,
    }),
    increasePct2: c.whole("increasePct2", x.increasePct2, {
      min: MIN_PCT2,
      max: MAX_PCT2,
    }),
    scopeNote: c.text("scopeNote", x.scopeNote),
    outOfScopeNote: c.text("outOfScopeNote", x.outOfScopeNote),
    status:
      x.status === undefined
        ? null
        : c.choice("status", x.status, STATUSES_AT_ADD),
    note: c.text("note", x.note),
  };
  if (
    value.startsOn !== null &&
    value.endsOn !== null &&
    value.endsOn < value.startsOn
  )
    c.note("endsOn", texts.fields.endBeforeStart);
  return { value, errors: c.errors };
};

type RenewValue = {
  startsOn: string | null;
  endsOn: string | null;
  amount: number | null;
  increasePct2: number | null;
  revisedOn: string | null;
  summary: string | null;
  file: Ref | null;
};

/** A renewal, checked and cleaned (the start is checked against the end in the service). */
const validateRenewInput = (
  texts: ContractTexts,
  input: unknown
): Checked<RenewValue> => {
  const x = fieldsOf(input);
  const c = checker(texts);
  const value: RenewValue = {
    startsOn: c.date("startsOn", x.startsOn),
    endsOn: c.date("endsOn", x.endsOn, { required: true }),
    amount: c.whole("amount", x.amount, { max: MAX_AMOUNT }),
    increasePct2: c.whole("increasePct2", x.increasePct2, {
      min: MIN_PCT2,
      max: MAX_PCT2,
    }),
    revisedOn: c.date("revisedOn", x.revisedOn),
    summary: c.text("summary", x.summary),
    file: c.ref("file", x.file),
  };
  return { value, errors: c.errors };
};

type RevisionValue = {
  contractId: string | null;
  revisedOn: string | null;
  sender: Side | null;
  summary: string | null;
  file: Ref | null;
  version: number | null;
};

/**
 * A draft revision's fields (and, when adding one, its contract; when changing one, its
 * `version`), checked and cleaned.
 */
const validateRevisionInput = (
  texts: ContractTexts,
  input: unknown,
  { adding }: { adding: boolean }
): Checked<RevisionValue> => {
  const x = fieldsOf(input);
  const c = checker(texts);
  const value: RevisionValue = {
    contractId: adding ? c.id("contractId", x.contractId) : null,
    revisedOn: c.date("revisedOn", x.revisedOn),
    sender:
      x.sender === undefined || x.sender === null
        ? null
        : c.choice("sender", x.sender, SIDES),
    summary: c.text("summary", x.summary),
    file: c.ref("file", x.file),
    version: c.version("version", x.version, { required: !adding }),
  };
  return { value, errors: c.errors };
};

type ScopeLineValue = {
  id: string | null;
  version: number | null;
  contractId: string | null;
  subject: Subject | null;
  serviceCode: string | null;
  description: string | null;
  frequencyRule: CalendarRule | null;
  quantity: number | null;
  unitPrice: number | null;
  note: string | null;
};

/** A scope line to save, checked and cleaned: it covers a location or an object. */
const validateScopeLineInput = (
  texts: ContractTexts,
  input: unknown
): Checked<ScopeLineValue> => {
  const x = fieldsOf(input);
  const c = checker(texts);
  const subject = c.ref("subject", x.subject, { required: true });
  const value: ScopeLineValue = {
    id: c.id("id", x.id, { required: false }),
    version: c.version("version", x.version, {
      required: x.id !== undefined && x.id !== null,
    }),
    contractId: c.id("contractId", x.contractId),
    subject:
      subject === null
        ? null
        : (SUBJECT_TYPES as readonly string[]).includes(subject.type)
          ? (subject as Subject)
          : c.note("subject.type", texts.fields.invalidSubject),
    serviceCode: c.text("serviceCode", x.serviceCode, {
      required: true,
      max: MAX_SHORT,
    }),
    description: c.text("description", x.description, { max: MAX_TITLE }),
    frequencyRule: c.rule("frequencyRule", x.frequencyRule),
    quantity: c.whole("quantity", x.quantity, { min: 1, max: MAX_QUANTITY }),
    unitPrice: c.whole("unitPrice", x.unitPrice, { max: MAX_PRICE }),
    note: c.text("note", x.note),
  };
  return { value, errors: c.errors };
};

type ObligationValue = {
  id: string | null;
  version: number | null;
  contractId: string | null;
  kind: ObligationKind | null;
  party: Side | null;
  title: string | null;
  dueOn: string | null;
  recurrenceRule: CalendarRule | null;
  responsibleUserId: string | null;
  note: string | null;
};

/** An obligation to save, checked and cleaned. */
const validateObligationInput = (
  texts: ContractTexts,
  input: unknown
): Checked<ObligationValue> => {
  const x = fieldsOf(input);
  const c = checker(texts);
  const value: ObligationValue = {
    id: c.id("id", x.id, { required: false }),
    version: c.version("version", x.version, {
      required: x.id !== undefined && x.id !== null,
    }),
    contractId: c.id("contractId", x.contractId),
    kind: c.choice("kind", x.kind, OBLIGATION_KINDS),
    party: c.choice("party", x.party, SIDES, "us"),
    title: c.text("title", x.title, { required: true, max: MAX_TITLE }),
    dueOn: c.date("dueOn", x.dueOn, { required: true }),
    recurrenceRule: c.rule("recurrenceRule", x.recurrenceRule),
    responsibleUserId: c.id("responsibleUserId", x.responsibleUserId, {
      required: false,
    }),
    note: c.text("note", x.note),
  };
  return { value, errors: c.errors };
};

type GenerateValue = {
  from: string | null;
  days: number;
  contractId: string | null;
};

/** A visit run's options, checked: the horizon is 1 to 366 days, 90 by default. */
const validateGenerateInput = (
  texts: ContractTexts,
  input: unknown
): Checked<GenerateValue> => {
  const x = fieldsOf(input);
  const c = checker(texts);
  const value: GenerateValue = {
    from: c.date("from", x.from),
    days:
      c.whole("days", x.days, { min: 1, max: MAX_HORIZON_DAYS }) ??
      DEFAULT_HORIZON_DAYS,
    contractId: c.id("contractId", x.contractId, { required: false }),
  };
  return { value, errors: c.errors };
};

export {
  checker,
  fieldsOf,
  validateContractInput,
  validateGenerateInput,
  validateObligationInput,
  validateRenewInput,
  validateRevisionInput,
  validateScopeLineInput,
};
export type {
  Checked,
  Checker,
  ContractValue,
  GenerateValue,
  ObligationValue,
  RenewValue,
  RevisionValue,
  ScopeLineValue,
};
