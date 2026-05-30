export type BankLogo = {
  key: string;
  label: string;
  logoUrl: string;
  color: string;
};

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const banks: Array<BankLogo & { aliases: string[] }> = [
  {
    key: "nubank",
    label: "Nubank",
    aliases: ["nubank", "nu bank", "nu", "roxinho"],
    logoUrl: "https://logo.clearbit.com/nubank.com.br",
    color: "#820ad1",
  },
  {
    key: "itau",
    label: "Itaú",
    aliases: ["itau", "itaú", "banco itau", "itaucard"],
    logoUrl: "https://logo.clearbit.com/itau.com.br",
    color: "#ec7000",
  },
  {
    key: "bradesco",
    label: "Bradesco",
    aliases: ["bradesco"],
    logoUrl: "https://logo.clearbit.com/bradesco.com.br",
    color: "#cc092f",
  },
  {
    key: "santander",
    label: "Santander",
    aliases: ["santander"],
    logoUrl: "https://logo.clearbit.com/santander.com.br",
    color: "#ec0000",
  },
  {
    key: "bb",
    label: "Banco do Brasil",
    aliases: ["banco do brasil", "bb"],
    logoUrl: "https://logo.clearbit.com/bb.com.br",
    color: "#f8d117",
  },
  {
    key: "caixa",
    label: "Caixa",
    aliases: ["caixa", "caixa economica", "caixa economica federal"],
    logoUrl: "https://logo.clearbit.com/caixa.gov.br",
    color: "#005ca9",
  },
  {
    key: "inter",
    label: "Inter",
    aliases: ["inter", "banco inter"],
    logoUrl: "https://logo.clearbit.com/bancointer.com.br",
    color: "#ff7a00",
  },
  {
    key: "c6",
    label: "C6 Bank",
    aliases: ["c6", "c6 bank", "c6bank"],
    logoUrl: "https://logo.clearbit.com/c6bank.com.br",
    color: "#111827",
  },
  {
    key: "picpay",
    label: "PicPay",
    aliases: ["picpay", "pic pay"],
    logoUrl: "https://logo.clearbit.com/picpay.com",
    color: "#21c25e",
  },
  {
    key: "mercadopago",
    label: "Mercado Pago",
    aliases: ["mercado pago", "mercadopago", "mp"],
    logoUrl: "https://logo.clearbit.com/mercadopago.com.br",
    color: "#00b1ea",
  },
  {
    key: "pagbank",
    label: "PagBank",
    aliases: ["pagbank", "pag bank", "pagseguro", "pag seguro"],
    logoUrl: "https://logo.clearbit.com/pagbank.com.br",
    color: "#ffe500",
  },
  {
    key: "btg",
    label: "BTG Pactual",
    aliases: ["btg", "btg pactual"],
    logoUrl: "https://logo.clearbit.com/btgpactual.com",
    color: "#172554",
  },
  {
    key: "xp",
    label: "XP",
    aliases: ["xp", "xp investimentos"],
    logoUrl: "https://logo.clearbit.com/xpi.com.br",
    color: "#111827",
  },
];

export const detectBankLogo = (name: string): BankLogo | null => {
  const normalized = normalize(name);
  if (!normalized) return null;

  const bank = banks.find((item) => item.aliases.some((alias) => normalized.includes(normalize(alias))));
  if (!bank) return null;

  const { aliases, ...result } = bank;
  return result;
};
