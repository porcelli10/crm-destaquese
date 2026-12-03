import { Op, QueryTypes } from "sequelize";
import sequelize from "../../database";
import Setting from "../../models/Setting";
import AutomationWebhook from "../../models/AutomationWebhook";
import { falasPedemResposta } from "../../helpers/clienteSemResposta";
import {
  CHAVE_AVISO_SEM_RESPOSTA,
  CHAVE_AVISO_SEM_RESPOSTA_MINUTOS,
  CHAVE_AVISO_SEM_RESPOSTA_REPETIR,
  JANELA_HORAS,
  MotivoSemResposta,
  avisoLigado,
  minutosDoAviso,
  motivoSemResposta,
  repetirDoAviso,
  usuarioRecebe
} from "../../helpers/avisoSemResposta";

/**
 * Conversas sem resposta que NÃO estão com o agente de IA, para o contador da
 * barra superior. Regras em helpers/avisoSemResposta.
 *
 * - "Sem resposta" = `Tickets.lastMessageFromMe = false` e a espera começa na
 *   primeira fala do cliente depois da última mensagem nossa (de qualquer
 *   origem). Espera mais antiga que 24 h fica de fora.
 * - "ok", "obrigado", emoji não contam (o mesmo filtro do gatilho "Cliente sem
 *   resposta da equipe"): despedida não é pendência.
 * - A lista da EMPRESA fica 20 s em memória; cada usuário recebe o recorte
 *   dele. O painel pergunta de minuto em minuto e a cada mensagem nova, e sem
 *   o cache seriam centenas de consultas por minuto na mesma tabela.
 */

const CACHE_MS = 20 * 1000;
const TETO = 200;

export interface ConversaSemResposta {
  ticketId: number;
  uuid: string;
  userId: number | null;
  contato: string;
  numero: string | null;
  ultimaMensagem: string;
  esperandoDesde: string;
  motivo: MotivoSemResposta;
}

interface ListaDaEmpresa {
  ativo: boolean;
  prazoMinutos: number;
  repetirMinutos: number;
  conversas: ConversaSemResposta[];
}

const cache = new Map<number, { em: number; lista: ListaDaEmpresa }>();

/** Para a tela de Opções: mudar a configuração vale na hora. */
export const esquecerConversasSemResposta = (companyId: number): void => {
  cache.delete(Number(companyId));
};

interface Linha {
  id: number;
  uuid: string;
  status: string;
  userId: number | null;
  lastMessage: string | null;
  contato: string | null;
  numero: string | null;
  suporte: boolean;
  iaPausada: boolean;
  desde: Date;
}

const lerConfiguracao = async (companyId: number) => {
  const linhas = await Setting.findAll({
    where: {
      companyId,
      key: {
        [Op.in]: [
          CHAVE_AVISO_SEM_RESPOSTA,
          CHAVE_AVISO_SEM_RESPOSTA_MINUTOS,
          CHAVE_AVISO_SEM_RESPOSTA_REPETIR
        ]
      }
    },
    attributes: ["key", "value"]
  });
  const valor = (k: string) => linhas.find(l => l.key === k)?.value;
  return {
    ativo: avisoLigado(valor(CHAVE_AVISO_SEM_RESPOSTA)),
    prazoMinutos: minutosDoAviso(valor(CHAVE_AVISO_SEM_RESPOSTA_MINUTOS)),
    repetirMinutos: repetirDoAviso(valor(CHAVE_AVISO_SEM_RESPOSTA_REPETIR))
  };
};

/*
 * `CAST(... AS timestamptz)`, nunca `::` — o `::` esbarra no `:nome` das
 * replacements do Sequelize. Messages entra sempre com `companyId`: o índice
 * da tabela é (companyId, ticketId).
 */
const SQL = `
  WITH cand AS (
    SELECT t."id", t."uuid", t."status", t."userId", t."lastMessage", t."contactId",
           EXISTS (
             SELECT 1 FROM "TicketTags" tt JOIN "Tags" tg ON tg."id" = tt."tagId"
              WHERE tt."ticketId" = t."id" AND lower(trim(tg."name")) = 'suporte'
           ) AS "suporte",
           EXISTS (
             SELECT 1 FROM "TicketTags" tt JOIN "Tags" tg ON tg."id" = tt."tagId"
              WHERE tt."ticketId" = t."id"
                AND (lower(trim(tg."name")) IN ('ia pausada', 'ia desligada') OR tg."manterAgentePausado")
           ) AS "iaPausada"
      FROM "Tickets" t
     WHERE t."companyId" = :companyId
       AND t."status" IN ('open', 'pending')
       AND NOT t."isGroup"
       AND NOT t."importedHistory"
       AND t."lastMessageFromMe" = false
  )
  SELECT cand."id", cand."uuid", cand."status", cand."userId", cand."lastMessage",
         cand."suporte", cand."iaPausada",
         c."name" AS "contato", c."number" AS "numero", x."desde"
    FROM cand
    LEFT JOIN "Contacts" c ON c."id" = cand."contactId"
   CROSS JOIN LATERAL (
     SELECT min(m."createdAt") AS "desde" FROM "Messages" m
      WHERE m."companyId" = :companyId AND m."ticketId" = cand."id"
        AND NOT m."fromMe" AND NOT m."importedHistory"
        AND m."createdAt" > coalesce(
          (SELECT max(m2."createdAt") FROM "Messages" m2
            WHERE m2."companyId" = :companyId AND m2."ticketId" = cand."id" AND m2."fromMe"),
          CAST('1970-01-01' AS timestamptz))
   ) x
   WHERE (cand."status" = 'open' OR cand."suporte" OR cand."iaPausada" OR :semAgente)
     AND x."desde" IS NOT NULL
     AND x."desde" >= :desde
     AND x."desde" <= :corte
   ORDER BY x."desde" ASC
   LIMIT ${TETO}`;

const falasDosCandidatos = async (
  companyId: number,
  ids: number[],
  desde: Date
): Promise<Map<number, { body: string | null; mediaType: string | null; createdAt: Date }[]>> => {
  const porTicket = new Map<number, { body: string | null; mediaType: string | null; createdAt: Date }[]>();
  if (!ids.length) return porTicket;
  const linhas = await sequelize.query<{ ticketId: number; body: string | null; mediaType: string | null; createdAt: Date }>(
    `SELECT m."ticketId", m."body", m."mediaType", m."createdAt" FROM "Messages" m
      WHERE m."companyId" = :companyId AND m."ticketId" IN (:ids)
        AND NOT m."fromMe" AND NOT m."importedHistory" AND m."createdAt" >= :desde`,
    { replacements: { companyId, ids, desde }, type: QueryTypes.SELECT }
  );
  for (const l of linhas) {
    const lista = porTicket.get(Number(l.ticketId)) || [];
    lista.push(l);
    porTicket.set(Number(l.ticketId), lista);
  }
  return porTicket;
};

export const listaDaEmpresa = async (companyId: number, agora: number = Date.now()): Promise<ListaDaEmpresa> => {
  const guardada = cache.get(companyId);
  if (guardada && agora - guardada.em < CACHE_MS) return guardada.lista;

  const config = await lerConfiguracao(companyId);
  let lista: ListaDaEmpresa = { ...config, conversas: [] };

  if (config.ativo) {
    const empresaSemAgente = (await AutomationWebhook.count({ where: { companyId } })) === 0;
    const desde = new Date(agora - JANELA_HORAS * 60 * 60 * 1000);
    const corte = new Date(agora - config.prazoMinutos * 60 * 1000);

    const linhas = await sequelize.query<Linha>(SQL, {
      replacements: { companyId, desde, corte, semAgente: empresaSemAgente },
      type: QueryTypes.SELECT
    });

    const falas = await falasDosCandidatos(
      companyId,
      linhas.map(l => Number(l.id)),
      desde
    );

    const conversas: ConversaSemResposta[] = [];
    for (const l of linhas) {
      const motivo = motivoSemResposta({
        status: l.status,
        suporte: !!l.suporte,
        iaPausada: !!l.iaPausada,
        empresaSemAgente
      });
      if (!motivo) continue;
      const inicio = new Date(l.desde);
      const desdeAEspera = (falas.get(Number(l.id)) || []).filter(f => new Date(f.createdAt) >= inicio);
      if (!falasPedemResposta(desdeAEspera)) continue;
      conversas.push({
        ticketId: Number(l.id),
        uuid: l.uuid,
        userId: l.userId ? Number(l.userId) : null,
        contato: l.contato || l.numero || "Contato",
        numero: l.numero,
        ultimaMensagem: String(l.lastMessage || "").slice(0, 120),
        esperandoDesde: inicio.toISOString(),
        motivo
      });
    }
    lista = { ...config, conversas };
  }

  cache.set(companyId, { em: agora, lista });
  if (cache.size > 500) {
    const maisAntiga = cache.keys().next().value;
    cache.delete(maisAntiga);
  }
  return lista;
};

/** O recorte do usuário: as dele e as sem dono. */
const ConversasSemRespostaService = async (
  companyId: number,
  userId: number,
  agora: number = Date.now()
): Promise<ListaDaEmpresa> => {
  const lista = await listaDaEmpresa(companyId, agora);
  return {
    ...lista,
    conversas: lista.conversas.filter(c => usuarioRecebe(c.userId, userId))
  };
};

export default ConversasSemRespostaService;
