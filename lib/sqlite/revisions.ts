import { checker, validateRevisionInput } from "@handijitcom/domain-contract";
import type { RevisionsApi } from "@handijitcom/domain-contract";

import type { Context } from "./context";
import { toRevision } from "./rows";

/**
 * A contract's revisions: the drafts exchanged with the customer (a file, its sender, what
 * changed) and, numbered among them, the renewals `contracts.renew` writes.
 */
const createRevisions = (context: Context): RevisionsApi => {
  const { stores, all, fail, invalid, tx, texts, live, today } = context;
  /** A live draft revision; a renewal changes only through its undo. */
  const draft = (id: string) => {
    const row = live("revision", id);
    if (row.kind === "renewal") fail("renewalRevision");
    return row;
  };

  return {
    addDraft: (input) =>
      tx(() => {
        const { value, errors } = validateRevisionInput(texts, input, {
          adding: true,
        });
        invalid(errors);
        const contract = live("contract", value.contractId);
        const contractId = contract.id as string;
        const revisionNo = context.nextRevisionNo(contractId);
        return toRevision(
          stores.revision.insert({
            contract_id: contractId,
            revision_no: revisionNo,
            revision_key: `${contractId}:${String(revisionNo)}`,
            kind: "draft",
            revised_on: value.revisedOn ?? today(),
            sender: value.sender,
            summary: value.summary,
            file_type: value.file?.type ?? null,
            file_id: value.file?.id ?? null,
            currency: contract.currency,
            starts_on: null,
            ends_on: null,
            amount: null,
            increase_pct2: null,
            previous_starts_on: null,
            previous_ends_on: null,
            previous_amount: null,
            previous_notice_days: null,
            previous_status: null,
          })
        );
      }),
    update: (id, patch) =>
      tx(() => {
        const row = draft(id);
        const { value, errors } = validateRevisionInput(texts, patch, {
          adding: false,
        });
        invalid(errors);
        return toRevision(
          stores.revision.update(id, value.version as number, {
            revised_on: value.revisedOn ?? row.revised_on,
            sender: value.sender,
            summary: value.summary,
            file_type: value.file?.type ?? null,
            file_id: value.file?.id ?? null,
          })
        );
      }),
    remove: (id, version) =>
      tx(() => {
        draft(id);
        const c = checker(texts);
        const checked = c.version("version", version, { required: true });
        invalid(c.errors);
        stores.revision.remove(id, checked as number);
      }),
    get: (id) => toRevision(live("revision", id)),
    list: (contractId) => {
      const contract = live("contract", contractId);
      return all(
        `SELECT * FROM contract_revision WHERE contract_id = ? AND deleted_at IS NULL
          ORDER BY revision_no, id`,
        contract.id as string
      ).map(toRevision);
    },
  };
};

export { createRevisions };
