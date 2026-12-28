// The module's Turkish words, in one place: the refusals (one sentence each, what happened and
// what to do), the field messages and the names of the kinds, statuses and states a screen
// shows. A program replaces any of them through the service's `texts` option; `{name}` marks a
// value filled in.

const CONTRACT_TEXTS = {
  errors: {
    invalid: "Bilgiler eksik ya da hatalı. İşaretli alanları düzeltin.",
    notFound: "{record} bulunamadı. Liste yenilenmiş olabilir; yeniden açın.",
    accountNotFound:
      "Hesap bulunamadı. Silinmiş olabilir; listeden yeniden seçin.",
    contractNoTaken:
      "“{contractNo}” numaralı bir sözleşme zaten var. Başka bir numara yazın.",
    statusFlow: "Sözleşme “{from}” durumundan “{to}” durumuna geçemez.",
    notTerminated: "Sözleşme {status}; geri alınacak bir fesih yok.",
    currencyLocked: "Sözleşmenin sürümü var; para birimi değiştirilemez.",
    contractInForce:
      "Sözleşme {status}; silinemez. Gerekiyorsa feshedin ya da sona erdirin.",
    renewalStatus: "Sözleşme {status}; yenilenemez.",
    notLatestRenewal: "Yalnız sözleşmenin son yenilemesi geri alınabilir.",
    renewalRevision:
      "Bu sürüm bir yenilemedir; değiştirmek için yenilemeyi geri alın.",
    visitStatus: "Ziyaret {status}; bu işlem yapılamaz.",
    obligationStatus: "Yükümlülük {status}; bu işlem yapılamaz.",
  },
  fields: {
    required: "Bu alan zorunlu.",
    tooLong: "En çok {max} karakter olabilir.",
    invalidDate: "Geçerli bir tarih girin (GG.AA.YYYY, 1900 ile 2999 arası).",
    invalidId: "Listeden bir kayıt seçin.",
    invalidType:
      "Kayıt türü <paket>.<varlık> biçiminde olmalı (ör. workorder.work_order).",
    invalidSubject: "Bir lokasyon ya da nesne seçin.",
    invalidChoice: "Listedeki seçeneklerden birini seçin.",
    invalidValue: "Geçerli bir değer girin.",
    invalidList: "Bir liste girin.",
    wholeNumber: "{min} ile {max} arasında bir tam sayı girin.",
    invalidCurrency: "Para birimi listesindeki bir kodu seçin (ör. TRY).",
    meterRule: "Takvim kuralı girin; sayaç kuralı burada kullanılamaz.",
    endBeforeStart: "Bitiş başlangıçtan önce olamaz.",
    beforeStart: "Sözleşmenin başlangıcından ({startsOn}) önce olamaz.",
    afterTerm: "Son yenilemenin başlangıcından ({startsOn}) sonra olamaz.",
    statusLocked:
      "Durum buradan değiştirilmez; yürürlüğe alma, fesih ve yenileme işlemlerini kullanın.",
  },
  records: {
    contract: "Sözleşme",
    revision: "Sözleşme sürümü",
    scopeLine: "Kapsam satırı",
    visit: "Ziyaret",
    obligation: "Yükümlülük",
  },
  kinds: {
    maintenance: "Bakım",
    corporate: "Kurumsal anlaşma",
    safekeeping: "Saklama",
  },
  statuses: {
    draft: "taslak",
    negotiation: "müzakerede",
    approval: "onayda",
    signing: "imzada",
    active: "yürürlükte",
    ended: "sona erdi",
    terminated: "feshedildi",
    not_renewed: "yenilenmedi",
  },
  renewalTypes: {
    automatic: "Kendiliğinden yenilenir",
    notice: "Bildirimle yenilenir",
    none: "Yenilenmez",
  },
  sides: {
    us: "Biz",
    counterparty: "Müşteri",
  },
  revisionKinds: {
    draft: "Taslak",
    renewal: "Yenileme",
  },
  obligationKinds: {
    delivery: "Teslim",
    payment: "Ödeme",
    price_update: "Fiyat güncelleme",
    insurance: "Sigorta poliçesi sunma",
    guarantee: "Teminat",
    report: "Rapor",
    renewal: "Yenileme",
    other: "Diğer",
  },
  obligationStates: {
    open: "açık",
    overdue: "gecikti",
    done: "tamamlandı",
    cancelled: "iptal edildi",
  },
  visitStatuses: {
    planned: "planlandı",
    done: "yapıldı",
    missed: "yapılmadı",
    cancelled: "iptal edildi",
  },
  calendarKinds: {
    end: "Bitiş",
    notice: "Son ihbar günü",
    renewal: "Yenileme",
    obligation: "Yükümlülük",
  },
  coverage: {
    noContract:
      "Bu müşterinin yürürlükte bir sözleşmesi yok; iş sözleşme dışı açılır.",
    notInScope:
      "Seçilen yer ya da nesne sözleşmenin kapsamında değil; iş kapsam dışı açılır.",
    serviceNotInScope:
      "“{serviceCode}” hizmeti sözleşmenin kapsamında değil; iş kapsam dışı açılır.",
  },
  tasks: {
    renewal: "Sözleşme yenilemesi",
  },
  cancelled: {
    contractClosed: "Sözleşme {status}.",
    lineRemoved: "Kapsam satırı silindi.",
  },
};

/** The sentences, group by group. */
type ContractTexts = {
  readonly [Group in keyof typeof CONTRACT_TEXTS]: {
    readonly [Key in keyof (typeof CONTRACT_TEXTS)[Group]]: string;
  };
};

/** A program's replacements: any group, any sentence. */
type ContractTextOverrides = {
  readonly [Group in keyof ContractTexts]?: Partial<ContractTexts[Group]>;
};

/** The module's words with a program's replacements over them. */
const mergeContractTexts = (
  overrides: ContractTextOverrides = {}
): ContractTexts => {
  const merged: Record<string, Record<string, string>> = {};
  for (const [group, words] of Object.entries(CONTRACT_TEXTS))
    merged[group] = {
      ...words,
      ...(overrides[group as keyof ContractTexts] as Record<string, string>),
    };
  return merged as ContractTexts;
};

/** A sentence with its `{name}` marks filled in; a mark without a value stays as it is. */
const fillText = (
  template: string,
  values: Readonly<Record<string, string | number>> = {}
): string =>
  template.replace(/\{(\w+)\}/g, (mark, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : mark
  );

export { CONTRACT_TEXTS, fillText, mergeContractTexts };
export type { ContractTextOverrides, ContractTexts };
