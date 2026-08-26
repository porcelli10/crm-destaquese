import Pipeline from "../../models/Pipeline";
import Whatsapp from "../../models/Whatsapp";

/**
 * Qual funil vale.
 *
 * É a implementação ÚNICA da pergunta, e ela aparece em quatro lugares: o
 * quadro do Kanban ao abrir, o lead que nasce numa conexão, a coluna de
 * fechamento por valor e a listagem de colunas. Com duas réguas, um card
 * nasceria num funil e apareceria noutro — e nada acusaria a divergência.
 */

/**
 * O funil PADRÃO da empresa: o de menor posição.
 *
 * Não há coluna `isDefault` de propósito — ela seria um segundo estado a manter
 * coerente, capaz de produzir dois padrões ao mesmo tempo ou nenhum. A posição
 * não sabe fazer isso.
 *
 * Devolve `null` numa empresa que nunca montou quadro. Não se cria funil
 * sozinho aqui: quem cria é uma pessoa, na tela, e um "Principal" nascendo por
 * efeito colateral de alguém abrir o Kanban apareceria em empresas que não
 * usam o recurso.
 */
export const pipelinePadrao = async (
  companyId: number
): Promise<Pipeline | null> =>
  Pipeline.findOne({
    where: { companyId },
    order: [
      ["position", "ASC"],
      ["id", "ASC"]
    ]
  });

/**
 * O id do funil de um card.
 *
 * **Nulo em `Tickets.pipelineId` quer dizer "o padrão da empresa", nunca
 * "nenhum".** É o que faz os 39 mil atendimentos anteriores aos pipelines
 * continuarem aparecendo no quadro principal sem terem sido carimbados um a
 * um — e é a razão de esta função existir em vez de cada tela ler a coluna.
 */
export const pipelineDoTicket = async (
  companyId: number,
  pipelineIdDoTicket: number | null | undefined
): Promise<number | null> => {
  if (pipelineIdDoTicket) return pipelineIdDoTicket;
  const padrao = await pipelinePadrao(companyId);
  return padrao?.id ?? null;
};

/**
 * Em qual funil nasce o lead que chegou por esta conexão.
 *
 * A conexão sem escolha usa o padrão — e é por isso que a migração não
 * precisou carimbar conexão nenhuma: todas continuam caindo no "Principal",
 * que é exatamente onde os cards já estavam.
 */
export const pipelineDaConexao = async (
  companyId: number,
  whatsappId: number | null | undefined
): Promise<number | null> => {
  if (whatsappId) {
    const conexao = await Whatsapp.findOne({
      where: { id: whatsappId, companyId },
      attributes: ["id", "pipelineId"]
    });
    if (conexao?.pipelineId) return conexao.pipelineId;
  }
  const padrao = await pipelinePadrao(companyId);
  return padrao?.id ?? null;
};
