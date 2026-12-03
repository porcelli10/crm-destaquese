import { QueryTypes } from "sequelize";
import * as Sentry from "@sentry/node";
import sequelize from "../../database";
import Setting from "../../models/Setting";
import Company from "../../models/Company";
import User from "../../models/User";
import TicketCustomField from "../../models/TicketCustomField";
import { logger } from "../../utils/logger";
import { falasPedemResposta } from "../../helpers/clienteSemResposta";
import {
  CHAVE_AVISO_SUPORTE,
  CHAVE_AVISO_SUPORTE_DESDE,
  horaDeAvisarSuporte,
  inicioDaEspera,
  mensagemDoAvisoSuporte,
  minutosDoAvisoSuporte
} from "../../helpers/suporteEsperando";
import AvisarNoPainelService from "./AvisarNoPainelService";
import DispatchAutomationWebhook from "./DispatchAutomationWebhook";
import { webhooksParaAConexao } from "../AutomationWebhookServices/ListAutomationWebhooksService";

/**
 * Cliente na aba Suporte sem resposta da equipe há X min → aviso no painel para a equipe da empresa
 * e evento `support.waiting` ao agente de IA (que manda o push no ntfy do cliente). Ver
 * helpers/suporteEsperando para o porquê e a configuração.
 *
 * Regras:
 * - Só atendimento `pending` com a etiqueta Suporte (é a aba Suporte). Aceitou = saiu da aba.
 * - Resposta HUMANA é `fromMe` que não veio do agente nem do sistema (`origin` ai/system não conta:
 *   a fala de transferência do agente não é atendimento).
 * - Uma vez por espera (marcador `_suporte_esperando` = início da espera); nova fala do cliente depois
 *   de uma resposta humana rearma.
 * - "ok", "obrigado", emoji não disparam (mesmo filtro do gatilho `client_waiting`).
 *   O push cita a última fala que pede resposta (não o "Obrigado" que veio depois dela).
 * - Só no expediente da empresa (sem expediente cadastrado: seg–sex 8–18h, sáb 8–12h).
 * - Sem passivo: na 1ª passada de cada empresa grava `avisoSuporteDesde`; espera anterior não dispara.
 *   Janela máxima de 24 h.
 * - Teto de 20 por empresa por passada. Nunca lança.
 */

const MARCADOR = "_suporte_esperando";
const TETO_POR_EMPRESA = 20;
const JANELA_MAXIMA_MS = 24 * 60 * 60 * 1000;

interface Candidato {
  ticketId: number;
  whatsappId: number | null;
  number: string | null;
  entrou: Date;
  ultimaHumana: Date | null;
  primeiraFala: Date | null;
}

const candidatos = async (companyId: number, tagId: number, desde: Date, corte: Date): Promise<Candidato[]> =>
  sequelize.query<Candidato>(
    `SELECT t."id" AS "ticketId", t."whatsappId", c."number", tt."createdAt" AS "entrou",
            h."ultimaHumana",
            (SELECT min(m."createdAt") FROM "Messages" m
              WHERE m."ticketId" = t."id" AND NOT m."fromMe" AND NOT m."importedHistory"
                AND m."createdAt" > coalesce(h."ultimaHumana", 'epoch'::timestamptz)) AS "primeiraFala"
       FROM "TicketTags" tt
       JOIN "Tickets" t ON t."id" = tt."ticketId"
       LEFT JOIN "Contacts" c ON c."id" = t."contactId"
      CROSS JOIN LATERAL (
        SELECT max(m."createdAt") AS "ultimaHumana" FROM "Messages" m
         WHERE m."ticketId" = t."id" AND m."fromMe" AND coalesce(m."origin", '') NOT IN ('ai', 'system')
      ) h
      WHERE tt."tagId" = :tagId
        AND t."companyId" = :companyId
        AND t."status" = 'pending'
        AND NOT t."isGroup"
        AND tt."createdAt" >= :desde
        AND tt."createdAt" <= :corte
      ORDER BY tt."createdAt" ASC
      LIMIT 200`,
    { replacements: { companyId, tagId, desde, corte }, type: QueryTypes.SELECT }
  );

const falasDepois = async (ticketId: number, depoisDe: Date | null) =>
  sequelize.query<{ body: string | null; mediaType: string | null }>(
    `SELECT m."body", m."mediaType" FROM "Messages" m
      WHERE m."ticketId" = :ticketId AND NOT m."fromMe" AND NOT m."importedHistory"
        AND m."createdAt" > :depoisDe
      ORDER BY m."createdAt" DESC LIMIT 20`,
    { replacements: { ticketId, depoisDe: depoisDe ?? new Date(0) }, type: QueryTypes.SELECT }
  );

/** Marca a espera; true = esta espera já foi avisada. */
const jaAvisou = async (ticketId: number, companyId: number, inicio: Date): Promise<boolean> => {
  const valor = inicio.toISOString();
  const marca = await TicketCustomField.findOne({ where: { ticketId, name: MARCADOR } });
  if (marca) {
    if (marca.value === valor) return true;
    await marca.update({ value: valor });
    return false;
  }
  await TicketCustomField.create({ ticketId, companyId, name: MARCADOR, value: valor } as any);
  return false;
};

const lerSetting = async (companyId: number, key: string): Promise<Setting | null> =>
  Setting.findOne({ where: { companyId, key } });

const AvisarSuporteEsperandoService = async (agora: number = Date.now()): Promise<void> => {
  const tags = await sequelize.query<{ id: number; companyId: number }>(
    `SELECT "id", "companyId" FROM "Tags" WHERE lower(trim("name")) = 'suporte'`,
    { type: QueryTypes.SELECT }
  );

  for (const tag of tags) {
    const companyId = tag.companyId;
    try {
      const minutos = minutosDoAvisoSuporte((await lerSetting(companyId, CHAVE_AVISO_SUPORTE))?.value);
      if (!minutos) continue;

      let desdeSetting = await lerSetting(companyId, CHAVE_AVISO_SUPORTE_DESDE);
      if (!desdeSetting) {
        await Setting.create({ companyId, key: CHAVE_AVISO_SUPORTE_DESDE, value: new Date(agora).toISOString() } as any);
        continue;
      }

      const empresa = await Company.findByPk(companyId, { attributes: ["id", "schedules"] });
      if (!horaDeAvisarSuporte(empresa?.schedules ?? [], agora)) continue;

      const ligadoDesde = new Date(desdeSetting.value);
      const desde = new Date(Math.max(ligadoDesde.getTime() || 0, agora - JANELA_MAXIMA_MS));
      const corte = new Date(agora - minutos * 60 * 1000);
      if (desde >= corte) continue;

      const lista = await candidatos(companyId, tag.id, desde, corte);
      let avisados = 0;
      let usuarios: number[] | null = null;

      for (const c of lista) {
        if (avisados >= TETO_POR_EMPRESA) break;
        if (!c.primeiraFala) continue; // nenhuma fala do cliente depois da última resposta humana
        const inicio = inicioDaEspera(new Date(c.entrou), new Date(c.primeiraFala));
        if (inicio > corte || inicio < desde) continue;
        if (!falasPedemResposta(await falasDepois(c.ticketId, c.ultimaHumana ? new Date(c.ultimaHumana) : null))) continue;
        if (await jaAvisou(c.ticketId, companyId, inicio)) continue;

        if (!usuarios) {
          const us = await User.findAll({ where: { companyId }, attributes: ["id"], limit: 20 });
          usuarios = us.map(u => u.id);
        }
        await AvisarNoPainelService({
          ticketId: c.ticketId,
          companyId,
          userIds: usuarios,
          mensagem: mensagemDoAvisoSuporte(minutos),
          coluna: "Suporte",
          automacao: "Aviso do sistema"
        });

        // A fala que o push cita é a última que PEDE resposta, não a última de todas: o cliente que
        // pergunta e depois manda "Obrigado" aparecia como "Última mensagem: Obrigado" e a loja lia o
        // aviso como alarme falso (Maxtec 03/12: "Tinha que ser hoje ainda" 13:45, "Obrigado" 13:49).
        const falas = await falasDepois(c.ticketId, c.ultimaHumana ? new Date(c.ultimaHumana) : null);
        const ultima = falas.find(f => falasPedemResposta([f])) ?? falas[0];
        if (c.number && (await webhooksParaAConexao(companyId, c.whatsappId)).length) {
          await DispatchAutomationWebhook(
            companyId,
            {
              event: "support.waiting",
              // Primeiro campo de propósito: é ele que o agente procura (ver ControlarAgenteDeIaService).
              numero: String(c.number),
              ticketId: c.ticketId,
              companyId,
              minutos: Math.round((agora - inicio.getTime()) / 60000),
              ultimaMensagem: String(ultima?.body ?? "").slice(0, 300)
            },
            c.whatsappId
          );
        }
        avisados += 1;
      }

      if (avisados) {
        logger.info(`[suporte-esperando] empresa ${companyId}: ${avisados} cliente(s) na aba Suporte sem resposta há ${minutos}+ min`);
      }
    } catch (err: any) {
      Sentry.captureException(err);
      logger.error(`[suporte-esperando] empresa ${companyId} falhou: ${err?.message || err}`);
    }
  }
};

export default AvisarSuporteEsperandoService;
