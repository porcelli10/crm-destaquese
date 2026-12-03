import {
  chaveDoModelo,
  lerPlanilhaDeAparelhos,
  parcelamento,
  separarModelo,
  taxasValidas
} from "../tabelaDeAparelhos";

// Recorte com o MESMO formato da planilha da Fast Buy Cell (2026-12-03).
const vazia = () => Array(12).fill("");
const linha = (valores: Record<number, any>) => {
  const l = vazia();
  Object.entries(valores).forEach(([i, v]) => {
    l[Number(i)] = v;
  });
  return l;
};

const planilha: any[][] = [
  linha({ 0: "🚨 SEMINOVO🚨", 3: "📱 LACRADO 📱" }),
  linha({ 0: "*📲 iPhone 14 128GB*", 1: true }),
  linha({ 8: 12, 9: "<< PARCELAS  👇", 10: "Taxa" }),
  linha({ 9: 1, 10: 1.0308 }),
  linha({ 9: 2, 10: 1.0426 }),
  linha({ 9: 12, 10: 1.1223 }),
  linha({ 0: "VALORES SEMINOVOS", 1: "Preço Base", 2: "Parcelado", 3: "VALORES LACRADOS", 4: "Preço Base" }),
  linha({ 0: "*📲 iPhone 12 64GB*", 1: 1897, 3: "*📲 IPHONE 15 • 128GB*", 4: 4097 }),
  linha({ 0: "*📲 iPhone 14 128GB*", 1: 2547, 3: "*📲 IPHONE 17 PRO • 256GB - LARANJA*", 4: 7797 }),
  linha({ 0: "*📲 iPhone 17 Pro Max 256GB*", 1: 7697, 3: "*📲 IPHONE 18 PRO MAX • 256GB — AZUL*", 4: 9247 }),
  linha({ 2: 0, 5: 0 }),
  linha({}),
  linha({ 0: "Valor Aparelho na TROCA", 2: "Bateria abaixo de 83% ou Tela com Detalhe / Trocada, confirmar caso a caso." }),
  linha({ 0: "Modelo ", 1: "Valor" }),
  linha({ 0: "Xr 64", 1: 250 }),
  linha({ 0: "13 Pro Max 128", 1: 2000, 2: "Cores: Azul, Vermelho, Amarelo e Verde. Pagar de R$100 a R$150 mais barato." }),
  linha({ 0: 17, 1: 4400 }),
  linha({ 0: "17 Pro Max", 1: 6000 })
];

describe("planilha de aparelhos da loja", () => {
  const lida = lerPlanilhaDeAparelhos(planilha);
  const doTipo = (k: string) => lida.linhas.filter(l => l.kind === k);

  it("lê seminovos, lacrados e troca pelos títulos", () => {
    expect(doTipo("seminovo")).toHaveLength(3);
    expect(doTipo("lacrado")).toHaveLength(3);
    expect(doTipo("troca")).toHaveLength(4);
  });

  it("separa modelo, capacidade e cor e tira emoji/asterisco", () => {
    expect(doTipo("seminovo")[1]).toEqual({
      kind: "seminovo", model: "iPhone 14", capacity: "128GB", color: null, price: 2547
    });
    expect(doTipo("lacrado")[1]).toMatchObject({ model: "iPhone 17 Pro", capacity: "256GB", color: "Laranja" });
    expect(doTipo("lacrado")[2]).toMatchObject({ model: "iPhone 18 Pro Max", color: "Azul", price: 9247 });
  });

  it("na troca o número final é a capacidade, e modelo sem ela fica sem", () => {
    expect(doTipo("troca")[0]).toMatchObject({ model: "iPhone XR", capacity: "64GB", price: 250 });
    expect(doTipo("troca")[1]).toMatchObject({ model: "iPhone 13 Pro Max", capacity: "128GB" });
    expect(doTipo("troca")[2]).toMatchObject({ model: "iPhone 17", capacity: null, price: 4400 });
    expect(doTipo("troca")[3]).toMatchObject({ model: "iPhone 17 Pro Max", capacity: null });
  });

  it("lê as taxas da maquininha e as regras da troca", () => {
    expect(lida.taxas).toEqual({ 1: 1.0308, 2: 1.0426, 12: 1.1223 });
    expect(lida.regrasTroca).toContain("abaixo de 83%");
    expect(lida.regrasTroca).toContain("Pagar de R$100");
  });
});

describe("parcelamento", () => {
  it("é o preço × taxa ÷ parcelas, como na planilha (12x de 238,21)", () => {
    const p = parcelamento(2547, { 1: 1.0308, 12: 1.1223 });
    expect(p.find(x => x.parcelas === 12)).toEqual({ parcelas: 12, parcela: 238.21, total: 2858.5 });
    expect(p[0].parcelas).toBe(1);
  });

  it("taxa fora da faixa é descartada", () => {
    expect(taxasValidas({ 12: 1.12, 30: 1.5, 3: 0.9, x: 1.1 })).toEqual({ 12: 1.12 });
  });
});

describe("chave do modelo", () => {
  it("ignora caixa, 'iPhone', 'GB' e espaço", () => {
    expect(chaveDoModelo("iPhone 14 Pro", "128 GB")).toBe(chaveDoModelo("14 pro", "128GB"));
    expect(chaveDoModelo("iPhone 14", "128GB")).not.toBe(chaveDoModelo("iPhone 14 Pro", "128GB"));
  });

  it("separarModelo devolve nulo para vazio", () => {
    expect(separarModelo("")).toBeNull();
    expect(separarModelo("*📲*")).toBeNull();
  });
});
