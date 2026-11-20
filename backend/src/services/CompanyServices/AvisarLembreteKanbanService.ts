import { Op } from "sequelize";
import { getIO } from "../../libs/socket";
import Setting from "../../models/Setting";
import { logger } from "../../utils/logger";
import { estaNaHora } from "../KanbanAutomationServices/recorrencia";
import {
  montarConfigDoLembrete,
  montarResumoDoKanban,
  lerLimiarDeDias,
  lerColunasIgnoradas,
  linhaDoItem,
  lerModoCards,
  ValoresDoLembrete
} from "../../helpers/lembreteDoKanban";
import ColunasParadasDoKanbanService from "./ColunasParadasDoKanbanService";
import AvisosDeCardsDaEmpresaService from "./LembreteDeCardsService";

const CHAVE_ULTIMO_ENVIO = "lembreteKanbanUltimoEnvio";

/** Grava a data deste envio; é ela que diz "já estava no aviso anterior". */
const gravarUltimoEnvio = async (companyId: number, agora: number) => {
  const valor = new Date(agora).toISOString();
  const [linha, criada] = await Setting.findOrCreate({
    where: { companyId, key: CHAVE_ULTIMO_ENVIO },
    defaults: { companyId, key: CHAVE_ULTIMO_ENVIO, value: valor } as any
  });
  if (!criada) await linha.update({ value: valor });
};


interface EntradaDoAviso {
  companyId: number;
  texto: string;
  limiarBruto?: string | null;
  ultimoBruto?: string | null;
  ignoradasBruto?: string | null;
  agora: number;
}

/**
 * O payload do popup, numa implementação só — usada pelo job e pela simulação
 * (`SimularLembreteKanbanService`). Falhar ao montar o resumo não cala o
 * lembrete: cai no texto de sempre.
 */
export const montarAvisoDoLembrete = async ({
  companyId,
  texto,
  limiarBruto,
  ultimoBruto,
  ignoradasBruto,
  agora
}: EntradaDoAviso) => {
  let resumo = null;
  try {
    const limiar = lerLimiarDeDias(limiarBruto);
    const ultimo = ultimoBruto ? new Date(ultimoBruto) : null;
    const colunas = await ColunasParadasDoKanbanService(
      companyId,
      limiar,
      ultimo && Number.isFinite(ultimo.getTime()) ? ultimo : null,
      agora,
      lerColunasIgnoradas(ignoradasBruto)
    );
    resumo = montarResumoDoKanban(colunas, agora);
  } catch (err: any) {
    logger.warn(
      `[lembreteKanban] resumo falhou na empresa ${companyId}, vai o texto: ${err?.message || err}`
    );
  }

  const payload = resumo
    ? {
        tipo: "lembreteKanban",
        central: true,
        titulo: resumo.titulo,
        itens: resumo.itens,
        outras: resumo.outras,
        mensagem: resumo.mensagem
      }
    : { tipo: "lembreteKanban", central: true, mensagem: texto };

  return { payload, resumo };
};

/**
 * O lembrete diário de "atualize o Kanban". Rodado pelo monitor Bull a cada
 * `INTERVALO_DO_MONITOR_MIN` minutos.
 *
 * ## Por que reaproveita o `estaNaHora` da recorrência
 *
 * A janela de "é agora" é exatamente a mesma do gatilho "Execução recorrente"
 * das automações: `(agora - intervalo, agora]`, no fuso do Brasil, com a virada
 * da meia-noite tratada. O horário cai em UMA passada só — sem marcador de "já
 * avisei hoje" para manter. Duas implementações do mesmo cálculo divergiriam
 * justamente na borda.
 *
 * ## Por que não duplica no deploy start-first
 *
 * Durante a troca há dois backends por ~30 s, mas o job repetível do Bull é
 * único no Redis pela `key`, então o `AvisarLembreteKanbanService` roda uma vez
 * por passada independentemente de quantas réplicas existam.
 *
 * ## Detalhes que não são preferência
 *
 * - **Varre só quem LIGOU**, pelo valor da chave — não itera as empresas todas.
 * - **Emite em `company-<id>-mainchannel`**: o lembrete é para TODO mundo com o
 *   painel aberto (decisão do Fabio), e não carrega nome de contato, então não
 *   há o risco de privacidade que obriga o aviso de coluna a ir por
 *   `user-<id>`.
 * - **`central: true`**: o popup fica no meio da tela e exige fechar — foi o que
 *   se pediu. O `TicketAssignedAlert` já sabe desenhar isso.
 * - **Em série e ordenadas por id**, como os outros monitores: o log de uma
 *   passada fica comparável com o da anterior.
 * - **NUNCA lança**: uma empresa com configuração estranha não derruba o aviso
 *   das outras.
 *
 * ## O modo em cards (2026-11-20)
 *
 * Com `lembreteKanbanCards` ligado, a empresa deixa de receber o resumo por
 * coluna: cada pessoa recebe os cards DELA, na sala `user-<id>`, com botões
 * que movem o card. Continua UMA consulta por empresa (ver
 * `LembreteDeCardsService`), e quem não tem card parado não recebe nada. Se a
 * montagem falhar, cai no resumo de sempre — o lembrete não se cala.
 */
const AvisarLembreteKanbanService = async (
  agora: number = Date.now()
): Promise<void> => {
  // Só as empresas que ligaram o lembrete, pelo valor da chave.
  const ligadas = await Setting.findAll({
    where: { key: "lembreteKanbanAtivo", value: "enabled" },
    attributes: ["companyId"]
  });
  if (!ligadas.length) return;

  const companyIds = Array.from(new Set(ligadas.map(s => s.companyId)));

  // As outras três chaves das empresas ligadas, numa consulta só.
  const demais = await Setting.findAll({
    where: {
      companyId: { [Op.in]: companyIds },
      key: {
        [Op.in]: [
          "lembreteKanbanAtivo",
          "lembreteKanbanHorario",
          "lembreteKanbanDias",
          "lembreteKanbanTexto",
          "lembreteKanbanDiasParado",
          "lembreteKanbanColunasIgnoradas",
          "lembreteKanbanCards",
          CHAVE_ULTIMO_ENVIO
        ]
      }
    }
  });

  const porEmpresa = new Map<number, ValoresDoLembrete>();
  const limiarPorEmpresa = new Map<number, string>();
  const ultimoEnvioPorEmpresa = new Map<number, string>();
  const ignoradasPorEmpresa = new Map<number, string>();
  const cardsPorEmpresa = new Map<number, string>();
  demais.forEach(s => {
    const atual = porEmpresa.get(s.companyId) || {};
    if (s.key === "lembreteKanbanAtivo") atual.ativo = s.value;
    if (s.key === "lembreteKanbanHorario") atual.horario = s.value;
    if (s.key === "lembreteKanbanDias") atual.dias = s.value;
    if (s.key === "lembreteKanbanTexto") atual.texto = s.value;
    if (s.key === "lembreteKanbanDiasParado") {
      limiarPorEmpresa.set(s.companyId, s.value);
    }
    if (s.key === "lembreteKanbanColunasIgnoradas") {
      ignoradasPorEmpresa.set(s.companyId, s.value);
    }
    if (s.key === "lembreteKanbanCards") {
      cardsPorEmpresa.set(s.companyId, s.value);
    }
    if (s.key === CHAVE_ULTIMO_ENVIO) {
      ultimoEnvioPorEmpresa.set(s.companyId, s.value);
    }
    porEmpresa.set(s.companyId, atual);
  });

  const io = getIO();

  for (const companyId of companyIds.sort((a, b) => a - b)) {
    try {
      const config = montarConfigDoLembrete(porEmpresa.get(companyId) || {});
      if (!config.ativo) continue; // defensivo; a busca já filtrou

      const gatilho = {
        type: "recurring" as const,
        time: config.time,
        weekdays: config.weekdays
      };
      if (!estaNaHora(gatilho, agora)) continue;

      if (lerModoCards(cardsPorEmpresa.get(companyId))) {
        try {
          const avisos = await AvisosDeCardsDaEmpresaService({
            companyId,
            limiarBruto: limiarPorEmpresa.get(companyId),
            ignoradasBruto: ignoradasPorEmpresa.get(companyId),
            agora
          });
          avisos.forEach((aviso, userId) => {
            io.to(`user-${userId}`).emit(
              `company-${companyId}-kanbanReminder`,
              aviso
            );
          });
          try {
            await gravarUltimoEnvio(companyId, agora);
          } catch (err: any) {
            logger.warn(
              `[lembreteKanban] não gravou o último envio da empresa ${companyId}: ${err?.message || err}`
            );
          }
          const totalDeCards = Array.from(avisos.values()).reduce(
            (n, a) => n + a.cards.length,
            0
          );
          logger.info(
            `[lembreteKanban] aviso em cards (empresa ${companyId}, ${config.time}): ` +
              (avisos.size
                ? `${avisos.size} pessoa(s), ${totalDeCards} card(s)`
                : "ninguém com card parado")
          );
          continue;
        } catch (err: any) {
          logger.warn(
            `[lembreteKanban] cards falharam na empresa ${companyId}, vai o resumo: ${err?.message || err}`
          );
        }
      }

      const { payload, resumo } = await montarAvisoDoLembrete({
        companyId,
        texto: config.texto,
        limiarBruto: limiarPorEmpresa.get(companyId),
        ultimoBruto: ultimoEnvioPorEmpresa.get(companyId),
        ignoradasBruto: ignoradasPorEmpresa.get(companyId),
        agora
      });

      io.to(`company-${companyId}-mainchannel`).emit(
        `company-${companyId}-kanbanReminder`,
        payload
      );

      // Grava DEPOIS do emit: é a referência do "já estava" do próximo aviso.
      try {
        await gravarUltimoEnvio(companyId, agora);
      } catch (err: any) {
        logger.warn(
          `[lembreteKanban] não gravou o último envio da empresa ${companyId}: ${err?.message || err}`
        );
      }

      logger.info(
        `[lembreteKanban] aviso enviado (empresa ${companyId}, ${config.time})` +
          (resumo
            ? `: ${resumo.itens.map(linhaDoItem).join("; ")}`
            : " sem cards parados")
      );
    } catch (err: any) {
      logger.error(
        `[lembreteKanban] falhou na empresa ${companyId}: ${err?.message || err}`
      );
    }
  }
};

export default AvisarLembreteKanbanService;
