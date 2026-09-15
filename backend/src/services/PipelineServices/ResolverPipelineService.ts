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
 * O funil padrão, CRIANDO-O se a empresa ainda não tem nenhum.
 *
 * A distinção com `pipelinePadrao` é de intenção, não de conveniência:
 * LER qual é o funil continua não criando nada — abrir o Kanban numa empresa
 * que não usa o recurso não pode fazer nascer um 'Principal'. Mas CRIAR uma
 * coluna, à mão ou por modelo, é um ato explícito de uma pessoa, e a coluna
 * não existe fora de um funil: materializá-lo ali é parte do ato, não efeito
 * colateral.
 *
 * Sem isto, as 7 empresas que nunca montaram quadro (medido em 2026-08-27:
 * 11, 14, 22, 26, 27, 28 e 29 — todas com ZERO coluna) ficavam sem saída, e
 * das duas maneiras: 'Usar um modelo' respondia `ERR_PIPELINE_NOT_FOUND`, e
 * criar coluna à mão gravava `pipelineId` nulo — que, por definição do
 * `KanbanListService`, não aparece em quadro nenhum. O segundo é o pior:
 * falha calada, com a pessoa achando que a coluna se perdeu.
 *
 * A migração de 2026-08-26 semeou o 'Principal' só onde já havia coluna de
 * Kanban — o que deixou de fora exatamente o público do botão de modelos: a
 * empresa nova, de quadro vazio.
 *
 * O nome é o MESMO da migração ('Principal'), senão a empresa nova teria um
 * funil chamado diferente do de todas as outras, sem motivo que alguém
 * consiga explicar depois.
 *
 * Quem GARANTE que não nascem dois é o índice único `(companyId, name)` —
 * `findOrCreate` sozinho tem janela entre a leitura e a escrita, e dois
 * cliques no mesmo segundo passariam os dois.
 */
export const garantirPipelinePadrao = async (
  companyId: number
): Promise<Pipeline> => {
  const existente = await pipelinePadrao(companyId);
  if (existente) return existente;

  const [funil] = await Pipeline.findOrCreate({
    where: { companyId, name: "Principal" },
    defaults: { companyId, name: "Principal", position: 0 } as any
  });

  return funil;
};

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

/** O que a tela escreve na raia quando o funil não a renomeou. */
export const NOME_PADRAO_DA_RAIA = "Em aberto";

/**
 * A raia "Em aberto" do funil de um card: qual funil, e como ela se chama.
 *
 * Existe para as automações da raia (`KanbanAutomations` com `tagId` nulo):
 * elas são POR FUNIL, e o card sem carimbo está no padrão da empresa — a
 * mesma régua de `pipelineDoTicket`. O nome vai para o aviso de painel e
 * para o registro de execução, que não têm Tag de onde tirá-lo.
 */
export const raiaDoFunil = async (
  companyId: number,
  pipelineIdDoTicket: number | null | undefined
): Promise<{ pipelineId: number; nome: string } | null> => {
  const id = await pipelineDoTicket(companyId, pipelineIdDoTicket);
  if (!id) return null;
  const funil = await Pipeline.findOne({
    where: { id, companyId },
    attributes: ["id", "defaultLaneName"]
  });
  if (!funil) return null;
  return { pipelineId: funil.id, nome: funil.defaultLaneName || NOME_PADRAO_DA_RAIA };
};
