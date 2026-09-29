import { Op } from "sequelize";

import Call from "../../models/Call";
import VoipIntegration from "../../models/VoipIntegration";
import { credencialDe } from "./VoipIntegrationService";
import { provedor } from "./provedorDeVoz";
import { aplicarAviso, buscarGravacao } from "./ReceberStatusDaLigacaoService";
import { logger } from "../../utils/logger";

/**
 * Descobre como terminaram as ligações feitas pelo CRM, perguntando ao
 * provedor — para quem não avisa por webhook (a Digital Vox). Roda de minuto
 * em minuto (`voipMonitor` no `queues.ts`).
 *
 * ## As janelas, e por que cada uma
 *
 * - **20 s depois do clique** antes de perguntar: antes disso a ligação nem
 *   começou, e a pergunta só gastaria uma ida ao provedor.
 * - **Até 30 min sem registro** a ligação continua "chamando": o relatório só
 *   ganha a linha quando a ligação ACABA, e uma conversa pode durar. Passado
 *   isso, sem linha nenhuma, vira "não atendida" — é o que acontece quando o
 *   atendente não atende o próprio aparelho e o cliente nunca é chamado.
 * - **Gravação até 30 min depois do fim**: o áudio aparece depois do
 *   registro. Depois disso ninguém mais procura sozinho; "Ouvir" na conversa
 *   procura de novo sob demanda.
 *
 * Uma consulta por ligação, e no máximo `TETO` por rodada: o volume esperado
 * é de algumas ligações por minuto, e o teto é a rede para um dia atípico.
 * Nunca lança: um provedor fora do ar não pode derrubar o job.
 */

const ESPERA_MS = 20 * 1000;
const DESISTE_MS = 30 * 60 * 1000;
const GRAVACAO_MS = 30 * 60 * 1000;
const TETO = 50;

export interface ResumoDaVerificacao {
  consultadas: number;
  encerradas: number;
  semRegistro: number;
  gravacoes: number;
  falhas: number;
}

const VerificarLigacoesService = async (
  agora: Date = new Date()
): Promise<ResumoDaVerificacao> => {
  const resumo: ResumoDaVerificacao = {
    consultadas: 0,
    encerradas: 0,
    semRegistro: 0,
    gravacoes: 0,
    falhas: 0
  };

  const pendentes = await Call.findAll({
    where: {
      status: { [Op.in]: ["iniciando", "chamando", "atendida"] },
      createdAt: {
        [Op.lte]: new Date(agora.getTime() - ESPERA_MS),
        [Op.gte]: new Date(agora.getTime() - 3 * 60 * 60 * 1000)
      }
    },
    order: [["createdAt", "ASC"]],
    limit: TETO
  });

  const semGravacao = await Call.findAll({
    where: {
      status: "encerrada",
      recordingUrl: null,
      endedAt: { [Op.gte]: new Date(agora.getTime() - GRAVACAO_MS) }
    },
    order: [["endedAt", "ASC"]],
    limit: TETO
  });

  if (!pendentes.length && !semGravacao.length) return resumo;

  // As contas das empresas envolvidas, uma leitura só.
  const empresas = Array.from(
    new Set([...pendentes, ...semGravacao].map(c => c.companyId))
  );
  const integracoes = await VoipIntegration.findAll({
    where: { companyId: { [Op.in]: empresas } }
  });
  const porEmpresa = new Map(integracoes.map(i => [i.companyId, i]));

  // Os registros do provedor que já têm dono, por empresa: um registro é de
  // uma ligação só (ver `LigacaoParaConsulta.ocupados`).
  const comRegistro = await Call.findAll({
    where: {
      companyId: { [Op.in]: empresas },
      externalId: { [Op.ne]: null },
      createdAt: { [Op.gte]: new Date(agora.getTime() - 4 * 60 * 60 * 1000) }
    },
    attributes: ["id", "companyId", "externalId"]
  });
  const ocupadosPorEmpresa = new Map<number, Set<string>>();
  for (const c of comRegistro) {
    if (!ocupadosPorEmpresa.has(c.companyId)) ocupadosPorEmpresa.set(c.companyId, new Set());
    ocupadosPorEmpresa.get(c.companyId)!.add(String(c.externalId));
  }

  for (const ligacao of pendentes) {
    const integracao = porEmpresa.get(ligacao.companyId);
    const p = provedor(integracao?.provider);
    // Provedor que avisa por webhook não é consultado aqui.
    if (!integracao || !p?.resultado) continue;
    const cred = credencialDe(integracao);
    if (!cred) continue;

    resumo.consultadas += 1;
    try {
      if (!ocupadosPorEmpresa.has(ligacao.companyId)) {
        ocupadosPorEmpresa.set(ligacao.companyId, new Set());
      }
      const ocupados = ocupadosPorEmpresa.get(ligacao.companyId)!;
      const r = await p.resultado(cred, {
        origin: ligacao.origin,
        destination: ligacao.destination,
        createdAt: ligacao.createdAt,
        externalId: ligacao.externalId,
        ocupados
      });

      if (r) {
        if (r.registro) ocupados.add(r.registro);
        await aplicarAviso(ligacao, {
          fase: "fim",
          atendida: r.atendida,
          durationSec: r.durationSec,
          cost: r.cost,
          externalId: r.registro || undefined
        });
        resumo.encerradas += 1;
        if (r.atendida && integracao.record) await buscarGravacao(ligacao);
        continue;
      }

      if (agora.getTime() - ligacao.createdAt.getTime() > DESISTE_MS) {
        await aplicarAviso(ligacao, {
          fase: "fim",
          atendida: false,
          failureReason:
            "Sem registro no provedor: o aparelho do atendente não atendeu, ou a ligação não completou."
        });
        resumo.semRegistro += 1;
      }
    } catch (err: any) {
      resumo.falhas += 1;
      logger.warn(`[voip] ligação ${ligacao.id}: consulta ao provedor falhou: ${err?.message}`);
    }
  }

  for (const ligacao of semGravacao) {
    const integracao = porEmpresa.get(ligacao.companyId);
    if (!integracao?.record) continue;
    if (await buscarGravacao(ligacao)) resumo.gravacoes += 1;
  }

  return resumo;
};

export default VerificarLigacoesService;
