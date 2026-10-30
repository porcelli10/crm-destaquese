import { QueryTypes } from "sequelize";
import * as Sentry from "@sentry/node";
import sequelize from "../../database";
import { logger } from "../../utils/logger";
import KanbanAutomation from "../../models/KanbanAutomation";
import Tag from "../../models/Tag";
import { parseJson } from "./RunEnterAutomationsService";
import ExecuteAutomationActionsService from "./ExecuteAutomationActionsService";
import { jaAlertou } from "./RunIdleAutomationsService";
import { prazoPorExtenso } from "./prazoDaColuna";
import {
  falasPedemResposta,
  minutosDoGatilho
} from "../../helpers/clienteSemResposta";

/**
 * Gatilho "Cliente sem resposta da equipe" (`client_waiting`, 2026-10-30).
 *
 * Dispara quando um atendimento ACEITO (`open`) que está na coluna tem, como
 * última fala, uma mensagem do cliente com mais de X minutos — ninguém da loja
 * (painel, celular, agente ou automação) respondeu depois dela.
 *
 * É a peça que substitui a retomada de 30 min do agente: em vez de o robô
 * entrar por cima de quem aceitou, a coluna avisa essa pessoa (ação "Avisar no
 * painel", com "o responsável pelo atendimento") e, se ainda assim ninguém
 * responder, devolve ao agente (ação "Devolver ao agente"). Configuração da
 * IBTECH: 1 min → aviso, 10 min → devolução, na coluna "3 - AGUARDANDO CLIENTE".
 *
 * ## Regras que não são preferência
 *
 * - **Só `open`.** Na fila (`pending`) o agente já está ativo e responde
 *   sozinho; o gatilho é sobre a EQUIPE não ter respondido.
 * - **Uma vez por fala do cliente.** O marcador `_kbauto_<id>` guarda o
 *   instante da última mensagem do cliente: a mesma espera não dispara duas
 *   vezes, e uma fala nova dele rearma.
 * - **"Ok", "obrigado", "vou ver" não contam.** Não há o que responder, e
 *   devolver por isso tiraria o atendimento de quem orçou. O marcador é gravado
 *   mesmo assim, para a rodada seguinte não reavaliar a mesma fala.
 * - **Janela: a fala tem de ser posterior ao `alertaValidoDesde`** (a regra
 *   ligada ou o gatilho editado) e das últimas 24 h. Sem isso, ligar o gatilho
 *   numa coluna cheia dispararia o passivo inteiro de uma vez.
 * - **`importedHistory` fica de fora** — mensagem importada tem data antiga e
 *   não é conversa de agora.
 * - **Teto de 50 por automação por rodada.** São avisos na tela de alguém e
 *   devoluções ao robô; uma leva de centenas não é recuperação, é enxurrada.
 * - **Nunca lança**: uma automação com problema não segura as outras.
 */

export const EVENTO_CLIENTE_ESPERANDO = "client_waiting";

const TETO_POR_RODADA = 50;
const JANELA_MAXIMA_MS = 24 * 60 * 60 * 1000;

interface Candidato {
  ticketId: number;
  ultimaEntrada: Date;
  ultimaSaida: Date | null;
}

const candidatos = async (
  tagId: number,
  companyId: number,
  minutos: number,
  valeDesde: Date
): Promise<Candidato[]> => {
  const agora = Date.now();
  const corte = new Date(agora - minutos * 60 * 1000);
  const desde = new Date(Math.max(valeDesde.getTime(), agora - JANELA_MAXIMA_MS));
  if (desde >= corte) return [];

  return sequelize.query<Candidato>(
    `SELECT t."id" AS "ticketId", u."ultimaEntrada", u."ultimaSaida"
       FROM "TicketTags" tt
       JOIN "Tickets" t ON t."id" = tt."ticketId"
      CROSS JOIN LATERAL (
        SELECT max(m."createdAt") FILTER (WHERE NOT m."fromMe") AS "ultimaEntrada",
               max(m."createdAt") FILTER (WHERE m."fromMe") AS "ultimaSaida"
          FROM "Messages" m
         WHERE m."companyId" = :companyId
           AND m."ticketId" = t."id"
           AND NOT m."importedHistory"
           AND m."createdAt" >= :desde
      ) u
      WHERE tt."tagId" = :tagId
        AND t."companyId" = :companyId
        AND t."status" = 'open'
        AND NOT t."isGroup"
        AND u."ultimaEntrada" IS NOT NULL
        AND u."ultimaEntrada" <= :corte
        AND (u."ultimaSaida" IS NULL OR u."ultimaSaida" < u."ultimaEntrada")
      ORDER BY u."ultimaEntrada" ASC
      LIMIT ${TETO_POR_RODADA}`,
    {
      replacements: { tagId, companyId, desde, corte },
      type: QueryTypes.SELECT
    }
  );
};

/** As falas do cliente depois da última resposta da loja. */
const falasPendentes = async (
  ticketId: number,
  companyId: number,
  depoisDe: Date
): Promise<{ body: string | null; mediaType: string | null }[]> =>
  sequelize.query(
    `SELECT m."body", m."mediaType"
       FROM "Messages" m
      WHERE m."companyId" = :companyId
        AND m."ticketId" = :ticketId
        AND NOT m."fromMe"
        AND NOT m."importedHistory"
        AND m."createdAt" > :depoisDe
      ORDER BY m."createdAt" DESC
      LIMIT 20`,
    {
      replacements: { ticketId, companyId, depoisDe },
      type: QueryTypes.SELECT
    }
  );

const RunClientWaitingAutomationsService = async (): Promise<void> => {
  const automations = await KanbanAutomation.findAll({
    where: { active: true },
    include: [{ model: Tag, as: "tag", attributes: ["id", "name"], required: false }]
  });

  for (const auto of automations) {
    try {
      const triggers = parseJson(auto.triggers);
      if (!Array.isArray(triggers)) continue;
      const gatilho = triggers.find((t: any) => t && t.type === EVENTO_CLIENTE_ESPERANDO);
      if (!gatilho) continue;

      // A raia "Em aberto" não tem linha em TicketTags; o gatilho é de coluna.
      if (!auto.tagId) continue;

      const minutos = minutosDoGatilho(gatilho);
      if (!minutos) {
        logger.warn(
          `[cliente-esperando] automação ${auto.id} ("${auto.name}") tem minutos inválidos; nada será disparado`
        );
        continue;
      }

      const actions = parseJson(auto.actions) || [];
      if (!Array.isArray(actions) || !actions.length) continue;

      const valeDesde = auto.alertaValidoDesde
        ? new Date(auto.alertaValidoDesde)
        : new Date(auto.updatedAt);

      const lista = await candidatos(auto.tagId, auto.companyId, minutos, valeDesde);
      let disparados = 0;

      for (const c of lista) {
        // Marca ANTES de agir: duas rodadas sobrepostas não disparam duas vezes.
        if (await jaAlertou(auto.id, { id: c.ticketId } as any, c.ultimaEntrada, auto.companyId)) {
          continue;
        }

        const desde = c.ultimaSaida ? new Date(c.ultimaSaida) : new Date(0);
        const falas = await falasPendentes(c.ticketId, auto.companyId, desde);
        if (!falasPedemResposta(falas)) continue;

        await ExecuteAutomationActionsService(actions, c.ticketId, auto.companyId, {
          automacao: auto.name,
          coluna: (auto as any).tag?.name ?? null,
          prazo: prazoPorExtenso(minutos),
          automationId: auto.id,
          tagId: auto.tagId,
          event: EVENTO_CLIENTE_ESPERANDO
        });
        disparados += 1;
      }

      if (disparados) {
        logger.info(
          `[cliente-esperando] automação ${auto.id} ("${auto.name}"): ${disparados} atendimento(s) com o cliente sem resposta há ${prazoPorExtenso(minutos)}`
        );
      }
    } catch (err: any) {
      Sentry.captureException(err);
      logger.error(
        `[cliente-esperando] automação ${auto.id} falhou: ${err?.message || err}`
      );
    }
  }
};

export default RunClientWaitingAutomationsService;
