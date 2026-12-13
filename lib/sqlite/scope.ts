import { ruleToJson } from "@handijitcom/recurrence";

import { checker, validateScopeLineInput } from "@handijitcom/domain-contract";
import type { ScopeApi } from "@handijitcom/domain-contract";

import type { Context } from "./context";
import { toScopeLine } from "./rows";

/**
 * A contract's scope lines (kapsam satırı): the location or object covered, the service code,
 * the frequency rule visits are generated from (its holiday behaviour included), the quantity
 * and the unit price.
 */
const createScope = (context: Context): ScopeApi => {
  const { stores, all, invalid, tx, texts, live, today } = context;

  const save: ScopeApi["save"] = (input) =>
    tx(() => {
      const { value, errors } = validateScopeLineInput(texts, input);
      invalid(errors);
      const contract = live("contract", value.contractId);
      const contractId = contract.id as string;
      const current =
        value.id === null ? undefined : live("scopeLine", value.id);
      if (current !== undefined && current.contract_id !== contractId)
        invalid({ contractId: texts.fields.invalidValue });
      const rule =
        value.frequencyRule === null ? null : ruleToJson(value.frequencyRule);
      const patch = {
        contract_id: contractId,
        subject_type: value.subject?.type,
        subject_id: value.subject?.id,
        service_code: value.serviceCode,
        description: value.description,
        frequency_rule: rule,
        quantity: value.quantity,
        unit_price: value.unitPrice,
        note: value.note,
      };
      if (current === undefined)
        return toScopeLine(stores.scopeLine.insert(patch));
      // A new rule makes a new horizon: the planned visits still ahead that no work order took
      // go, so the next run generates the new rule's occurrences.
      if (current.frequency_rule !== rule)
        for (const visit of all(
          `SELECT id, version FROM contract_visit
            WHERE scope_line_id = ? AND deleted_at IS NULL AND status = 'planned'
              AND work_order_id IS NULL AND due_on > ?
            ORDER BY id`,
          current.id as string,
          today()
        ))
          stores.visit.remove(visit.id as string, visit.version as number);
      return toScopeLine(
        stores.scopeLine.update(
          current.id as string,
          value.version as number,
          patch
        )
      );
    });

  return {
    save,
    get: (id) => toScopeLine(live("scopeLine", id)),
    list: (contractId) => {
      const contract = live("contract", contractId);
      return all(
        `SELECT * FROM contract_scope_line WHERE contract_id = ? AND deleted_at IS NULL
          ORDER BY created_at, id`,
        contract.id as string
      ).map(toScopeLine);
    },
    remove: (id, version) =>
      tx(() => {
        const row = live("scopeLine", id);
        const c = checker(texts);
        const checked = c.version("version", version, { required: true });
        invalid(c.errors);
        stores.scopeLine.remove(id, checked as number);
        context.cancelPlannedVisits(
          row.contract_id as string,
          today(),
          texts.cancelled.lineRemoved,
          { scopeLineId: id }
        );
      }),
  };
};

export { createScope };
