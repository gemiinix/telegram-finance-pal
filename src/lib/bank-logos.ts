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
    logoUrl: "https://cdn.simpleicons.org/nubank/820AD1",
    color: "#820ad1",
  },
  {
    key: "itau",
    label: "Itaú",
    aliases: ["itau", "itaú", "banco itau", "itaucard"],
    logoUrl: "https://cdn.simpleicons.org/itau/EC7000",
    color: "#ec7000",
  },
  {
    key: "bradesco",
    label: "Bradesco",
    aliases: ["bradesco"],
    logoUrl: "https://cdn.simpleicons.org/bradesco/CC092F",
    color: "#cc092f",
  },
  {
    key: "santander",
    label: "Santander",
    aliases: ["santander"],
    logoUrl: "https://cdn.simpleicons.org/santander/EC0000",
    color: "#ec0000",
  },
  {
    key: "bb",
    label: "Banco do Brasil",
    aliases: ["banco do brasil", "bb"],
    logoUrl: "https://cdn.simpleicons.org/bancodobrasil/F8D117",
    color: "#f8d117",
  },
  {
    key: "caixa",
    label: "Caixa",
    aliases: ["caixa", "caixa economica", "caixa economica federal"],
    logoUrl: "https://cdn.simpleicons.org/caixa/F39200",
    color: "#005ca9",
  },
  {
    key: "inter",
    label: "Inter",
    aliases: ["inter", "banco inter"],
    logoUrl: "https://cdn.simpleicons.org/inter/FF7A00",
    color: "#ff7a00",
  },
  {
    key: "c6",
    label: "C6 Bank",
    aliases: ["c6", "c6 bank", "c6bank"],
    logoUrl: "https://cdn.simpleicons.org/c6bank/111827",
    color: "#111827",
  },
  {
    key: "picpay",
    label: "PicPay",
    aliases: ["picpay", "pic pay"],
    logoUrl: "https://cdn.simpleicons.org/picpay/21C25E",
    color: "#21c25e",
  },
  {
    key: "mercadopago",
    label: "Mercado Pago",
    aliases: ["mercado pago", "mercadopago", "mp"],
    logoUrl: "https://cdn.simpleicons.org/mercadopago/00B1EA",
    color: "#00b1ea",
  },
  {
    key: "pagbank",
    label: "PagBank",
    aliases: ["pagbank", "pag bank", "pagseguro", "pag seguro"],
    logoUrl: "https://cdn.simpleicons.org/pagseguro/FFC801",
    color: "#ffc801",
  },
  {
    key: "btg",
    label: "BTG Pactual",
    aliases: ["btg", "btg pactual"],
    logoUrl: "https://cdn.simpleicons.org/btgpactual/172554",
    color: "#172554",
  },
  {
    key: "xp",
    label: "XP",
    aliases: ["xp", "xp investimentos"],
    logoUrl: "https://cdn.simpleicons.org/x/111827",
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
