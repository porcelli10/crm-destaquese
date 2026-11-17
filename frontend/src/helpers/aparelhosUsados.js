import api from "../services/api";

/*
 * Vocabulário do módulo de aparelhos usados. As CHAVES são as mesmas do
 * backend (helpers/aparelhoUsado.ts) — mudou um lado, mude o outro.
 */

export const ACESSORIOS_DA_COMPRA = [
  { chave: "caixa", rotulo: "Caixa" },
  { chave: "carregador", rotulo: "Carregador" },
  { chave: "nota_fiscal", rotulo: "Nota Fiscal" },
];

export const ACESSORIOS_DA_VENDA = [
  { chave: "caixa", rotulo: "Caixa" },
  { chave: "carregador", rotulo: "Carregador/Cabo" },
];

// As mesmas do Caixa: a compra e a venda viram lançamentos lá.
export const FORMAS_DE_PAGAMENTO = [
  "PIX",
  "Dinheiro",
  "Cartão de débito",
  "Cartão de crédito",
  "Transferência",
];

export const CONDICOES = [
  {
    campo: "marcasDeUso",
    rotulo: "Marcas de uso",
    opcoes: [
      { chave: "nao", rotulo: "Não" },
      { chave: "sim", rotulo: "Sim" },
    ],
  },
  {
    campo: "tela",
    rotulo: "Tela",
    opcoes: [
      { chave: "ok", rotulo: "OK" },
      { chave: "marcas", rotulo: "Marcas" },
      { chave: "trocada", rotulo: "Trocada" },
    ],
  },
  { campo: "cameras", rotulo: "Câmeras", opcoes: [{ chave: "ok", rotulo: "OK" }] },
  { campo: "biometria", rotulo: "Face/Touch ID", opcoes: [{ chave: "ok", rotulo: "OK" }] },
];

export const SITUACOES = {
  disponivel: { rotulo: "Em estoque", cor: "#16A34A" },
  vendido: { rotulo: "Vendido", cor: "#2563EB" },
  cancelado: { rotulo: "Cancelado", cor: "#6B7280" },
};

/** IMEI: 15 dígitos com dígito verificador (Luhn). Só para AVISAR na tela. */
export const imeiValido = (valor) => {
  const d = String(valor || "").replace(/\D/g, "");
  if (d.length !== 15) return false;
  let soma = 0;
  for (let i = 0; i < 15; i += 1) {
    let n = Number(d[i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    soma += n;
  }
  return soma % 10 === 0;
};

/** O endereço do contato em uma linha (os campos vêm da ficha da NFS-e). */
export const enderecoDoContato = (c) => {
  if (!c) return "";
  const rua = [c.addressStreet, c.addressNumber].filter(Boolean).join(", ");
  const partes = [
    [rua, c.addressComplement].filter(Boolean).join(" - "),
    c.addressDistrict,
    [c.addressCity, c.addressState].filter(Boolean).join(" - "),
  ].filter(Boolean);
  return partes.join(", ");
};

/** Baixa um dos termos (PDF) gerado pelo servidor. */
export const baixarTermo = async (aparelho, tipo) => {
  const rota = tipo === "venda" ? "sale-term" : "purchase-term";
  const resposta = await api.get(`/used-devices/${aparelho.id}/${rota}`, {
    responseType: "blob",
  });
  const nome = `termo-${tipo === "venda" ? "venda" : "aquisicao"}-${aparelho.numero}.pdf`;
  const url = window.URL.createObjectURL(new Blob([resposta.data], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => window.URL.revokeObjectURL(url), 2000);
};

/** Fotos por etapa; o mesmo teto do servidor (`helpers/fotoDoAparelho.ts`). */
export const MAX_FOTOS_POR_ETAPA = 9;

/**
 * Sobe fotos JÁ reduzidas (Blob JPEG) para a compra ou a venda e devolve o
 * aparelho atualizado. Um envio só: o servidor confere todas antes de gravar.
 */
export const enviarFotos = async (aparelhoId, etapa, blobs) => {
  const dados = new FormData();
  dados.append("stage", etapa);
  blobs.forEach((b, i) => dados.append("photos", b, `foto-${etapa}-${i + 1}.jpg`));
  const { data } = await api.post(`/used-devices/${aparelhoId}/photos`, dados);
  return data;
};
