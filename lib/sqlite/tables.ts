import { defineTable, schemaTable } from "@handijitcom/data";

const PREFIX = "contract_";

// The module's tables as `@handijitcom/data`'s table registry knows them (ORTAK §2): the class
// of each, its columns with their types and scales, the business keys and the fields folded into
// `search`. The store, the sync and the export archive read these declarations;
// `CONTRACT_SCHEMA_SQL` makes the same tables. Every table is `main`: a contract, its revisions,
// scope lines, visits and obligations are records the user makes and changes. Money is in the
// contract's currency's minor unit (`kurus`, with `currency`), an increase `pct2`, a quantity
// `qty4` and a unit price `price4` (ORTAK §4). The customer is `domain-party`'s `party_account`
// by foreign key (the dependency's direction); a covered location or object, a file, a task and
// a work order are polymorphic references.

const contract = defineTable({
  name: "contract_contract",
  prefix: PREFIX,
  class: "main",
  columns: {
    contract_no: { type: "text", nullable: true, specName: "numara" },
    // Unique among live contracts without regard to case (ORTAK §6).
    contract_no_key: {
      type: "text",
      nullable: true,
      businessKey: "contract_no",
    },
    title: { type: "text", nullable: true, specName: "ad" },
    kind: { type: "text", specName: "tur" },
    account_id: {
      type: "id",
      references: "party_account",
      specName: "hesap",
    },
    responsible_user_id: { type: "id", nullable: true, specName: "sorumlu" },
    currency: { type: "text", specName: "para_birimi" },
    amount: {
      type: "integer",
      nullable: true,
      scale: "kurus",
      specName: "donem_bedeli",
    },
    payment_terms: { type: "text", nullable: true, specName: "odeme_duzeni" },
    starts_on: { type: "date", specName: "baslangic" },
    term_starts_on: { type: "date", specName: "donem_baslangic" },
    ends_on: { type: "date", specName: "bitis" },
    renewal_type: { type: "text", specName: "yenileme_turu" },
    notice_days: { type: "integer", nullable: true, specName: "ihbar_suresi" },
    renewal_task_days: { type: "integer", specName: "yenileme_gorev_gunu" },
    increase_pct2: {
      type: "integer",
      nullable: true,
      scale: "pct2",
      specName: "artis_orani",
    },
    scope_note: { type: "text", nullable: true, specName: "kapsam_notu" },
    out_of_scope_note: {
      type: "text",
      nullable: true,
      specName: "kapsam_disi_notu",
    },
    status: { type: "text", specName: "durum" },
    terminated_on: { type: "date", nullable: true, specName: "fesih_tarihi" },
    termination_reason: {
      type: "text",
      nullable: true,
      specName: "fesih_nedeni",
    },
    lost_reason: { type: "text", nullable: true, specName: "kayip_nedeni" },
    lost_to: { type: "text", nullable: true, specName: "gecilen_firma" },
    note: { type: "text", nullable: true, specName: "aciklama" },
  },
  search: ["contract_no", "title"],
  description:
    "A contract (sözleşme): the customer's account, kind, term, period value, renewal, notice and renewal task days, increase and status; the term in force is read with its renewals.",
});

const revision = defineTable({
  name: "contract_revision",
  prefix: PREFIX,
  class: "main",
  columns: {
    contract_id: {
      type: "id",
      references: "contract_contract",
      specName: "sozlesme",
    },
    revision_no: { type: "integer", specName: "surum_numarasi" },
    // `<contract id>:<revision no>`, unique among live revisions: two files that numbered a
    // revision alike offline meet as a recorded conflict.
    revision_key: { type: "text", businessKey: true },
    kind: { type: "text" },
    revised_on: { type: "date", specName: "tarih" },
    sender: { type: "text", nullable: true, specName: "gonderen_taraf" },
    summary: { type: "text", nullable: true, specName: "degisiklik_ozeti" },
    file_type: { type: "text", nullable: true },
    file_id: { type: "id", nullable: true, specName: "dosya" },
    currency: { type: "text" },
    starts_on: { type: "date", nullable: true },
    ends_on: { type: "date", nullable: true },
    amount: { type: "integer", nullable: true, scale: "kurus" },
    increase_pct2: { type: "integer", nullable: true, scale: "pct2" },
    previous_starts_on: { type: "date", nullable: true },
    previous_ends_on: { type: "date", nullable: true },
    previous_amount: { type: "integer", nullable: true, scale: "kurus" },
    previous_notice_days: { type: "integer", nullable: true },
    previous_status: { type: "text", nullable: true },
  },
  description:
    "A revision (sözleşme sürümü): a draft exchanged with its file and sender, or a renewal with the term and amount it replaced.",
});

const scopeLine = defineTable({
  name: "contract_scope_line",
  prefix: PREFIX,
  class: "main",
  columns: {
    contract_id: {
      type: "id",
      references: "contract_contract",
      specName: "sozlesme",
    },
    subject_type: { type: "text" },
    subject_id: { type: "id", specName: "lokasyon_ya_da_nesne" },
    service_code: { type: "text", specName: "hizmet_kodu" },
    description: { type: "text", nullable: true },
    frequency_rule: { type: "json", nullable: true, specName: "siklik_kurali" },
    quantity: {
      type: "integer",
      nullable: true,
      scale: "qty4",
      specName: "miktar",
    },
    unit_price: {
      type: "integer",
      nullable: true,
      scale: "price4",
      specName: "birim_bedel",
    },
    note: { type: "text", nullable: true },
  },
  description:
    "A scope line (kapsam satırı): the location or object covered, the service code, how often (holiday behaviour in the rule) and at what unit price.",
});

const visit = defineTable({
  name: "contract_visit",
  prefix: PREFIX,
  class: "main",
  columns: {
    contract_id: { type: "id", references: "contract_contract" },
    scope_line_id: { type: "id", references: "contract_scope_line" },
    occurrence_key: { type: "text", specName: "tekil_olusum_anahtari" },
    // `<scope line id>:<occurrence key>`, unique among live visits: an occurrence is visited
    // once, also across two files.
    visit_key: { type: "text", businessKey: true },
    planned_on: { type: "date" },
    due_on: { type: "date" },
    holiday: { type: "boolean", specName: "tatil_isareti" },
    status: { type: "text" },
    done_on: { type: "date", nullable: true },
    work_order_type: { type: "text", nullable: true },
    work_order_id: { type: "id", nullable: true },
    reason: { type: "text", nullable: true },
    // Set when the service cancelled the visit for its contract (`contract_closed`,
    // `renewal_undone`): a renewal that brings the term back plans it again.
    cancel_cause: { type: "text", nullable: true },
  },
  description:
    "A visit (ziyaret) generated from a scope line's rule within the horizon, once per occurrence, with its holiday flag, planned work order and outcome.",
});

const obligation = defineTable({
  name: "contract_obligation",
  prefix: PREFIX,
  class: "main",
  columns: {
    contract_id: {
      type: "id",
      references: "contract_contract",
      specName: "sozlesme",
    },
    kind: { type: "text", specName: "tur" },
    party: { type: "text", specName: "taraf" },
    title: { type: "text" },
    due_on: { type: "date", specName: "son_tarih" },
    recurrence_rule: {
      type: "json",
      nullable: true,
      specName: "tekrar_kurali",
    },
    responsible_user_id: { type: "id", nullable: true, specName: "sorumlu" },
    status: { type: "text", specName: "durum" },
    done_on: { type: "date", nullable: true },
    cancel_reason: { type: "text", nullable: true },
    evidence_type: { type: "text", nullable: true },
    evidence_id: { type: "id", nullable: true, specName: "kanit_belgesi" },
    task_type: { type: "text", nullable: true },
    task_id: { type: "id", nullable: true },
    previous_id: {
      type: "id",
      nullable: true,
      references: "contract_obligation",
    },
    // Unique among live obligations: a contract's renewal for one end, and the next occurrence
    // of a completed one, open once, also across two files.
    obligation_key: { type: "text", nullable: true, businessKey: true },
    note: { type: "text", nullable: true },
  },
  description:
    "An obligation (yükümlülük): what one side owes by a day, its recurrence, evidence and follow-up task; renewals are obligations too.",
});

/** The module's tables, as `@handijitcom/data`'s registry reads them. */
const CONTRACT_TABLES = Object.freeze({
  contract,
  revision,
  scopeLine,
  visit,
  obligation,
  schema: schemaTable(PREFIX),
});

export { CONTRACT_TABLES };
