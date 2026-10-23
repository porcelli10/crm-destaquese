import { Op } from "sequelize";
import Tag from "../../models/Tag";
import { logger } from "../../utils/logger";

/**
 * A ETIQUETA que desliga o agente de IA num contato (2026-10-03).
 *
 * ## O que ela é
 *
 * Uma etiqueta comum (`kanban = 0`) com `manterAgentePausado = true`. É o
 * mesmo campo da coluna que mantém o agente pausado
 * (`AgenteTravadoPelaColunaService`), e a trava é a MESMA régua: enquanto a
 * etiqueta estiver no atendimento, nenhuma porta de retomada passa — devolver
 * para a fila, finalizar, "Retomar o agente" de automação, `/encerrar`, o job
 * de despausa das 3 h. É por isso que ela é "superior": a guarda mora no
 * `DispatchAutomationWebhook`, que é o gargalo de tudo que fala com o agente.
 *
 * ## A diferença para a coluna: a etiqueta PAUSA e DESPAUSA sozinha
 *
 * | | coluna travada | etiqueta |
 * |---|---|---|
 * | entrar / pôr | só impede retomar | **pausa** o agente |
 * | sair / tirar | retoma | **retoma** |
 *
 * A coluna não pausa porque já existe a ação "Pausar o agente" na aba
 * Automações dela. A etiqueta não tem automação: quem a põe no dedo quer o
 * robô calado AGORA, e uma etiqueta que só impedisse retomar deixaria o robô
 * respondendo até alguém aceitar o atendimento — o oposto do pedido.
 *
 * Tirar a etiqueta manda `agent.resume`, que passa pela mesma guarda: se o
 * card estiver numa coluna travada (ou houver OUTRA etiqueta de pausa), a
 * retomada é segurada e nada muda.
 *
 * ## Toda empresa nasce com uma
 *
 * `garantirEtiquetaDePausa` roda na criação da empresa e na migration que
 * semeou as existentes. A régua é o CAMPO, não o nome: renomear a etiqueta
 * não desliga nada, e qualquer outra etiqueta pode ser marcada na tela.
 *
 * ⚠️ O nome NÃO pode ser "IA Pausada": essa é a etiqueta que o próprio agente
 * põe ao ser pausado e tira ao ser retomado. Marcada como trava, a retomada
 * dele seria engolida e ela nunca sairia.
 */

export const NOME_ETIQUETA_DE_PAUSA = "IA Desligada";
export const COR_ETIQUETA_DE_PAUSA = "#DC2626";

/** Cria a etiqueta de pausa na empresa, se ela ainda não tiver nenhuma. */
export const garantirEtiquetaDePausa = async (
  companyId: number
): Promise<Tag | null> => {
  const existente = await Tag.findOne({
    where: { companyId, kanban: 0, manterAgentePausado: true }
  });
  if (existente) return null;

  // Homônima sem a marca (alguém criou na mão antes): marca ela em vez de
  // criar uma segunda com o mesmo nome — o `AddTagToContactService` acha
  // etiqueta por NOME e pegaria qualquer uma das duas.
  const homonima = await Tag.findOne({
    where: { companyId, kanban: 0, name: NOME_ETIQUETA_DE_PAUSA }
  });
  if (homonima) {
    await homonima.update({ manterAgentePausado: true });
    return homonima;
  }

  return Tag.create({
    name: NOME_ETIQUETA_DE_PAUSA,
    color: COR_ETIQUETA_DE_PAUSA,
    companyId,
    kanban: 0,
    manterAgentePausado: true
  } as any);
};

interface MudancaDeEtiquetas {
  ticketId: number;
  companyId: number;
  adicionadas?: Array<number | string>;
  removidas?: Array<number | string>;
}

const ids = (lista?: Array<number | string>): number[] =>
  (lista || []).map(Number).filter(n => Number.isFinite(n) && n > 0);

/**
 * Reage a etiquetas postas/tiradas de um atendimento: pôr uma etiqueta de
 * pausa PAUSA o agente; tirar RETOMA (sujeito à guarda).
 *
 * Pôr e tirar na mesma operação (o `/tags/sync` regrava a lista) → pausa
 * vence: o atendimento terminou com uma etiqueta de pausa nele.
 *
 * **NUNCA rejeita** — os chamadores disparam sem `await`, e uma promessa
 * flutuante que rejeita derruba o processo do Node.
 */
export const reagirAEtiquetasDoAtendimento = async ({
  ticketId,
  companyId,
  adicionadas,
  removidas
}: MudancaDeEtiquetas): Promise<"pausar" | "retomar" | null> => {
  try {
    const postas = ids(adicionadas);
    const tiradas = ids(removidas);
    if (!ticketId || (!postas.length && !tiradas.length)) return null;

    const marcadas: any[] = await Tag.findAll({
      where: {
        id: { [Op.in]: [...postas, ...tiradas] },
        companyId,
        kanban: 0,
        manterAgentePausado: true
      },
      attributes: ["id", "name"],
      raw: true
    });
    if (!marcadas.length) return null;

    const nomePorId = new Map(marcadas.map(t => [Number(t.id), t.name]));
    const posta = postas.find(id => nomePorId.has(id));
    const tirada = tiradas.find(id => nomePorId.has(id));
    const acao = posta ? "pausar" : tirada ? "retomar" : null;
    if (!acao) return null;

    // Import tardio: ControlarAgenteDeIa → DispatchAutomationWebhook →
    // AgenteTravadoPelaColuna formam ciclo com quem chama isto.
    const ControlarAgenteDeIaService = (
      await import("./ControlarAgenteDeIaService")
    ).default;

    const nome = nomePorId.get((posta ?? tirada) as number);
    await ControlarAgenteDeIaService({
      ticketId,
      companyId,
      acao,
      automacao: `etiqueta "${nome}" ${acao === "pausar" ? "posta" : "tirada"}`,
      etiqueta: nome
    });
    return acao;
  } catch (erro: any) {
    logger.warn(
      `[etiquetaDePausa] ticket ${ticketId} (empresa ${companyId}): ${erro?.message ||
        erro}`
    );
    return null;
  }
};
