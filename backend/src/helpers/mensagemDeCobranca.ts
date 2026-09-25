/**
 * O texto da cobrança: as variáveis que a loja pode escrever e como elas viram
 * frase.
 *
 * Helper PURO, sem model e sem banco, pelo mesmo motivo do `tagTones` e do
 * `numeroBrasileiro`: quem só precisa montar a frase não deve carregar o
 * Sequelize junto — e é o que permite testar as bordas (valor zero, vencimento
 * vazio, atraso de um dia) sem subir nada.
 *
 * A mesma frase serve aos DOIS canais. Textos separados por canal seriam duas
 * configurações que ninguém mantém em sincronia, e a divergência apareceria do
 * pior jeito: o cliente recebendo duas versões da mesma cobrança.
 */

export const CHAVE_MENSAGEM_DE_COBRANCA = "financeChargeMessage";

/** Aceitas no texto. A lista vai para a tela — ninguém deve adivinhar. */
export const VARIAVEIS_DE_COBRANCA = [
  { key: "{{cliente}}", label: "Nome do cliente" },
  { key: "{{primeiroNome}}", label: "Primeiro nome do cliente" },
  { key: "{{valor}}", label: "Valor (R$ 120,00)" },
  { key: "{{vencimento}}", label: "Data de vencimento (06/08/2026)" },
  { key: "{{descricao}}", label: "Descrição do lançamento" },
  { key: "{{atraso}}", label: "Dias em atraso (0 se ainda não venceu)" },
  { key: "{{empresa}}", label: "Nome da sua empresa" }
];

/**
 * O padrão é curto de propósito.
 *
 * Ele vai também por SMS, onde o segmento acaba em 160 caracteres — e cai para
 * **70** se houver um único caractere fora do GSM-03.38. Este texto não tem
 * acento nenhum justamente por isso: com "Olá" e "está" ele custaria o dobro,
 * sem nada na tela avisando. A loja pode reescrever como quiser; quem mostra o
 * preço de cada versão é o contador de segmentos do modal.
 */
export const MENSAGEM_PADRAO =
  "Oi {{primeiroNome}}, tudo bem? Passando para lembrar do valor de " +
  "{{valor}} referente a {{descricao}}, com vencimento em {{vencimento}}. " +
  "Qualquer duvida e so chamar por aqui. Obrigado! - {{empresa}}";

export interface DadosDaCobranca {
  clienteNome?: string | null;
  valor?: number | string | null;
  vencimento?: string | Date | null;
  descricao?: string | null;
  empresaNome?: string | null;
  /** injetável para o teste não depender do relógio */
  hoje?: Date;
}

/*
 * "R$ 100,00" — e o espaço ali é um espaço COMUM, não o não-quebrável.
 *
 * `toLocaleString("pt-BR", { style: "currency" })` separa o símbolo do número
 * com **U+00A0**, o espaço não-quebrável. Ele é invisível e custa dinheiro: não
 * existe no alfabeto GSM-03.38, então joga a mensagem inteira para UCS-2 e o
 * segmento cai de 160 para 70 caracteres — **toda cobrança por SMS com
 * `{{valor}}` custava o dobro**.
 *
 * Medido em 2026-09-25, no render real da Empresa 1: "Oi Ana! Lembrete: R$
 * 100,00 de Mensalidade vence em 30/09/2026." tem 85 caracteres e saía como
 * **2 segmentos**. O contador da tela até acusava — mas o caractere que ele
 * mostrava como culpado era, na tela, um espaço igual aos outros, impossível de
 * achar olhando.
 *
 * A troca não muda nada no que se lê (os dois desenham o mesmo espaço) e vale
 * para os três canais: no WhatsApp e no e-mail ele era inofensivo, e aqui era
 * metade da fatura.
 */
const formatarDinheiro = (valor: unknown): string => {
  const n = Number(valor);
  return (Number.isFinite(n) ? n : 0)
    .toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL"
    })
    .replace(/ /g, " ");
};

/**
 * O vencimento é `DATEONLY` — "2026-08-06", sem hora.
 *
 * `new Date("2026-08-06")` é interpretado como MEIA-NOITE UTC, e o container
 * roda em UTC enquanto a loja vive em UTC-3: formatado pelo fuso local, o dia
 * 6 vira dia 5. Por isso a data é partida na mão, sem passar por `Date`. É a
 * mesma classe de armadilha já documentada no `periodoDoRelatorio`, onde o
 * relógio do servidor fazia "hoje" virar amanhã depois das 21h.
 */
const partesDaData = (valor: unknown): [number, number, number] | null => {
  if (!valor) return null;

  const texto =
    valor instanceof Date ? valor.toISOString().slice(0, 10) : String(valor).slice(0, 10);

  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!m) return null;

  return [Number(m[1]), Number(m[2]), Number(m[3])];
};

export const formatarVencimento = (valor: unknown): string => {
  const partes = partesDaData(valor);
  if (!partes) return "a combinar";
  const [ano, mes, dia] = partes;
  return `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`;
};

/**
 * Dias de atraso. Nunca negativo: o que ainda não venceu tem atraso ZERO, não
 * "-3 dias" — a frase "3 dias em atraso" com sinal invertido diria o oposto do
 * que acontece.
 */
export const diasEmAtraso = (vencimento: unknown, hoje = new Date()): number => {
  const partes = partesDaData(vencimento);
  if (!partes) return 0;

  const [ano, mes, dia] = partes;
  const venc = Date.UTC(ano, mes - 1, dia);
  const agora = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());

  const dias = Math.floor((agora - venc) / 86400000);
  return dias > 0 ? dias : 0;
};

const primeiroNome = (nome?: string | null): string =>
  String(nome || "").trim().split(/\s+/)[0] || "";

export const variaveisDaCobranca = (
  dados: DadosDaCobranca
): Record<string, string> => ({
  cliente: String(dados.clienteNome || "").trim(),
  primeiroNome: primeiroNome(dados.clienteNome),
  valor: formatarDinheiro(dados.valor),
  vencimento: formatarVencimento(dados.vencimento),
  descricao: String(dados.descricao || "").trim(),
  atraso: String(diasEmAtraso(dados.vencimento, dados.hoje)),
  empresa: String(dados.empresaNome || "").trim()
});

/**
 * Troca os `{{n}}` pelos valores.
 *
 * Marcador DESCONHECIDO fica como está, e isso é deliberado: apagá-lo deixaria
 * uma frase que parece pronta e não está. É a mesma decisão da prévia do
 * template, onde a variável em branco continua aparecendo como `{{n}}`.
 */
export const renderizarCobranca = (
  modelo: string,
  dados: DadosDaCobranca
): string => {
  const valores = variaveisDaCobranca(dados);

  return String(modelo || "")
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (marcador, nome) =>
      valores[nome] !== undefined ? valores[nome] : marcador
    )
    .trim();
};

/**
 * O modelo guardado, com o padrão por baixo.
 *
 * Texto em branco cai no padrão em vez de virar mensagem vazia: um SMS sem
 * corpo é recusado pelo provedor e um WhatsApp vazio é um balão em branco na
 * conversa do cliente.
 */
export const lerModeloDeCobranca = (bruto?: string | null): string => {
  const texto = String(bruto || "").trim();
  return texto || MENSAGEM_PADRAO;
};
