import { Op } from "sequelize";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import TicketReferral from "../../models/TicketReferral";
import TicketOrigin from "../../models/TicketOrigin";
import {
  normalizarMarcador,
  podeSerMarcador
} from "../../helpers/marcadorDeOrigem";
import { marcadoresPendentes } from "./cacheDeSugestoes";
import { escolherEtiquetaDeOrigem } from "../../helpers/etiquetaDeOrigem";
import { logger } from "../../utils/logger";

/**
 * Marca com a etiqueta **Orgânico** o atendimento que nasceu SEM origem — nem
 * anúncio da Meta, nem marcador de campanha.
 *
 * ## A etiqueta já existia, e parou sozinha
 *
 * Na IBTECH a tag "Orgânico" está em 1.973 atendimentos, ao lado de "Meta" e
 * "Google - <campanha>". Quem as aplicava é o **agente de IA**, por
 * `POST /api/tags/add`, e a decisão de qual mandar mora no PROMPT dele — não em
 * código. Foi por isso que ela sumiu em 2026-08-21 às 17:39 sem nada quebrar:
 * bastou alguém editar o prompt. As irmãs continuaram vivas ("Meta" até 30/08,
 * "Google" até 31/08), o que torna o buraco ainda mais difícil de notar.
 *
 * Aqui a decisão é do CRM, que **sabe** a origem: `TicketReferrals` e
 * `TicketOrigins` já estão resolvidos quando isto roda. Não depende de o agente
 * estar no ar nem de um modelo lembrar da instrução.
 *
 * ## A empresa LIGA criando a etiqueta
 *
 * Sem tag chamada "Orgânico" na empresa, o serviço não faz nada — e **não a
 * cria**. Sem isso, um deploy espalharia uma etiqueta nova por 20 empresas que
 * não pediram nada, e a primeira notícia seria a etiqueta aparecendo nos cards.
 * É a mesma régua da exigência de motivo de finalização, que só passa a valer
 * quando existe um motivo cadastrado.
 *
 * A comparação ignora maiúscula e espaço nas pontas, mas **não acento**: é a
 * mesma régua do modelo de pipeline do Kanban, e "Organico" e "Orgânico" são
 * etiquetas diferentes na tela.
 *
 * ## Só no atendimento que NASCE
 *
 * Quem chama passa a bandeira `nasceuAgora` do `FindOrCreateTicketService`.
 * Rodando em toda mensagem recebida, isto custaria duas consultas por mensagem
 * — o oposto da ordem de filtros que o `DetectarOrigemDoLeadService` documenta
 * ao lado, e por um resultado idêntico: a origem chega junto da primeira
 * mensagem.
 *
 * A conversa REABERTA não é remarcada, e é decisão: a etiqueta descreve de onde
 * o atendimento veio, e um cliente que volta a escrever meses depois não virou
 * um lead orgânico novo.
 *
 * ## "Sem origem" não é o mesmo que "sem regra cadastrada"
 *
 * Esta era a premissa errada, e ela custou 64 etiquetas na empresa 9 entre
 * 14/08 e 01/09 (medido em 2026-09-01). O lead chega com a frase da landing
 * page — "Olá, gostaria de um atendimento especializado!", 52 contatos, sem
 * regra —, o detector não acha regra que case, e aqui isso lia como orgânico.
 *
 * Quando a frase já é uma **sugestão pendente**, o CRM deixa de afirmar: ela
 * não é orgânica, é INDECIDIDA, e quem decide é a pessoa na tela
 * `/lead-origins`. Confirmar lá conserta o passado sozinho (o
 * `AplicarRegraAoHistoricoService` reprocessa e o `TirarEtiquetaOrganico` roda).
 *
 * Isto **não** cobre a frase vista uma vez só — ela fica abaixo do limiar de 5
 * contatos e é indistinguível de alguém digitando. Para essa cauda existe o
 * campo de marcador à mão na tela; nenhuma automação a resolve.
 *
 * ## Nunca lança
 *
 * Roda no fim do webhook, depois de a mensagem já estar gravada. Um erro ao
 * ETIQUETAR não pode derrubar o recebimento — é a mesma regra do registrador da
 * linha do tempo e do detector de origem.
 */
export const NOME_DA_ETIQUETA_ORGANICO = "orgânico";

export const acharEtiquetaOrganico = async (
  companyId: number
): Promise<Tag | null> => {
  const tags = await Tag.findAll({
    where: { companyId },
    attributes: ["id", "name"]
  });

  // "Orgânico" exato, ou agrupado ("ORIGEM | Orgânico") — o exato vence (helpers/etiquetaDeOrigem).
  return escolherEtiquetaDeOrigem(tags, NOME_DA_ETIQUETA_ORGANICO);
};

const MarcarLeadOrganicoService = async (
  ticketId: number,
  companyId: number,
  nasceuAgora: boolean,
  corpo?: string | null
): Promise<boolean> => {
  try {
    if (!ticketId || !companyId || !nasceuAgora) return false;

    const etiqueta = await acharEtiquetaOrganico(companyId);
    if (!etiqueta) return false;

    /*
     * As duas origens são conferidas AQUI e não presumidas pelo chamador. No
     * webhook o referral é gravado antes da mensagem e o marcador depois, então
     * quando isto roda as duas já valem — mas amarrar a ordem ao chamador faria
     * a régua depender de cinco webhooks continuarem concordando entre si.
     */
    const [temReferral, temOrigem] = await Promise.all([
      TicketReferral.count({ where: { ticketId } }),
      TicketOrigin.count({ where: { ticketId } })
    ]);

    if (temReferral || temOrigem) return false;

    /*
     * A frase que ainda ESPERA decisão não é orgânica — é indecidida.
     *
     * O guard de comprimento vem antes de propósito: ele é uma conta em
     * memória e dispensa o cache para a esmagadora maioria das mensagens, que
     * são curtas. É a mesma ordem de filtros que o `DetectarOrigemDoLeadService`
     * documenta ao lado.
     *
     * **Falhar aqui NÃO etiqueta.** A exceção sobe para o catch de baixo, que
     * devolve `false`. É deliberado: não dá para afirmar uma origem que não se
     * conseguiu conferir, e a etiqueta que falta é recuperável pelo
     * `scripts/marcarLeadsOrganicos.ts` — a que sobra, não: ela vira número no
     * relatório de fechamento por origem.
     */
    if (podeSerMarcador(corpo)) {
      const pendentes = await marcadoresPendentes(companyId);
      if (pendentes.has(normalizarMarcador(corpo))) {
        logger.info(
          `Lead orgânico: ticket ${ticketId} NÃO etiquetado — a frase é uma sugestão de marcador pendente de decisão em /lead-origins (empresa ${companyId})`
        );
        return false;
      }
    }

    /*
     * A conferência é EXPLÍCITA, e não `ignoreDuplicates`.
     *
     * O reflexo aqui é confiar no índice, como o `AplicarOrigemAoTicketService`
     * faz — mas **`TicketTags` não tem chave primária nem índice único**: só
     * duas FKs. `ignoreDuplicates` e `ON CONFLICT DO NOTHING` não fazem nada
     * nela, e o INSERT entra de novo, calado.
     *
     * Isso não foi deduzido do schema: a primeira versão usava
     * `ignoreDuplicates` e a chamada de verificação em produção duplicou a
     * linha do ticket 49889 (1 -> 2). Foi só por isso que apareceu.
     *
     * A janela de corrida que sobra é teórica: a bandeira `nasceuAgora` faz
     * isto rodar UMA vez por atendimento. Um índice único em
     * (ticketId, tagId) seria a trava de verdade — e provavelmente vale, já
     * que o banco inteiro não tem uma única duplicata hoje —, mas aquela
     * tabela é a do Kanban e mexer no schema dela é outro assunto.
     */
    const jaTem = await TicketTag.count({
      where: { ticketId, tagId: etiqueta.id }
    });
    if (jaTem) return false;

    await TicketTag.create({ ticketId, tagId: etiqueta.id });

    logger.info(`Lead orgânico: ticket ${ticketId} etiquetado (empresa ${companyId})`);
    return true;
  } catch (err) {
    logger.error(`Falha ao marcar lead orgânico do ticket ${ticketId}: ${err}`);
    return false;
  }
};

/**
 * Tira a etiqueta quando a origem aparece DEPOIS.
 *
 * Medido em produção: 98% dos marcadores chegam na 1ª mensagem, mas 2% são o
 * mesmo cliente mandando o link marcado na segunda. Sem isto aquele atendimento
 * ficaria com "Orgânico" **e** "Google - <campanha>" ao mesmo tempo, e a
 * etiqueta deixaria de significar o que promete.
 *
 * Nunca lança, pelo mesmo motivo do serviço acima.
 */
export const TirarEtiquetaOrganico = async (
  ticketIds: number[],
  companyId: number
): Promise<void> => {
  try {
    if (!ticketIds.length || !companyId) return;

    const etiqueta = await acharEtiquetaOrganico(companyId);
    if (!etiqueta) return;

    const removidos = await TicketTag.destroy({
      where: { ticketId: { [Op.in]: ticketIds }, tagId: etiqueta.id }
    });

    if (removidos) {
      logger.info(
        `Lead orgânico: etiqueta removida de ${removidos} atendimento(s) que ganharam origem`
      );
    }
  } catch (err) {
    logger.error(`Falha ao remover a etiqueta de orgânico: ${err}`);
  }
};

export default MarcarLeadOrganicoService;
