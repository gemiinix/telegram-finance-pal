export type BankLogo = {
  key: string;
  label: string;
  fileName: string;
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
  { key: "nubank", label: "Nubank", aliases: ["nubank", "nu bank", "nu", "roxinho"], fileName: "nubank.svg", color: "#820ad1" },
  { key: "itau", label: "Itaú", aliases: ["itau", "itaú", "banco itau", "itaucard"], fileName: "itau.svg", color: "#ec7000" },
  { key: "bradesco", label: "Bradesco", aliases: ["bradesco"], fileName: "bradesco.svg", color: "#cc092f" },
  { key: "santander", label: "Santander", aliases: ["santander"], fileName: "santander.svg", color: "#ec0000" },
  { key: "bb", label: "Banco do Brasil", aliases: ["banco do brasil", "bb"], fileName: "bb.svg", color: "#f8d117" },
  { key: "caixa", label: "Caixa", aliases: ["caixa", "caixa economica", "caixa economica federal"], fileName: "caixa.svg", color: "#005ca9" },
  { key: "inter", label: "Inter", aliases: ["inter", "banco inter"], fileName: "inter.svg", color: "#ff7a00" },
  { key: "c6", label: "C6 Bank", aliases: ["c6", "c6 bank", "c6bank"], fileName: "c6.svg", color: "#111827" },
  { key: "picpay", label: "PicPay", aliases: ["picpay", "pic pay"], fileName: "picpay.svg", color: "#21c25e" },
  { key: "mercadopago", label: "Mercado Pago", aliases: ["mercado pago", "mercadopago", "mp"], fileName: "mercadopago.svg", color: "#00b1ea" },
  { key: "pagbank", label: "PagBank", aliases: ["pagbank", "pag bank", "pagseguro", "pag seguro"], fileName: "pagbank.svg", color: "#ffc801" },
  { key: "btg", label: "BTG Pactual", aliases: ["btg", "btg pactual"], fileName: "btg.svg", color: "#172554" },
  { key: "xp", label: "XP", aliases: ["xp", "xp investimentos"], fileName: "xp.svg", color: "#111827" },
  { key: "porto", label: "Porto", aliases: ["porto", "porto seguro", "porto bank", "porto seguro bank", "cartao porto", "cartão porto"], fileName: "porto.svg", color: "#00a3e0" },
  { key: "shopee", label: "Shopee", aliases: ["shopee", "shoppe", "shopee pay", "shopeepay"], fileName: "shopee.svg", color: "#ee4d2d" },
];

export const detectBankLogo = (name: string): BankLogo | null => {
  const normalized = normalize(name);
  if (!normalized) return null;

  const bank = banks.find((item) => item.aliases.some((alias) => normalized.includes(normalize(alias))));
  if (!bank) return null;

  const { aliases, ...result } = bank;
  return result;
};
