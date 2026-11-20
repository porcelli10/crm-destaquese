import { Op } from "sequelize";
import Setting from "../../models/Setting";
import KanbanReminderEvent from "../../models/KanbanReminderEvent";
import { partesLocais } from "../../helpers/horarioDeExpediente";
import {
  aindaDeveVerHoje,
  lerModoCards,
  minutosDesdeOHorarioDeHoje,
  montarConfigDoLembrete
} from "../../helpers/lembreteDoKanban";
import { montarAvisoDoLembrete } from "./AvisarLembreteKanbanService";
import AvisosDeCardsDaEmpresaService from "./LembreteDeCardsService";

interface Entrada {
  userId: number;
  companyId: number;
  agora?: number;
}

/**
 * O aviso de HOJE para quem abriu o painel depois do horário (2026-11-20).
 *
 * O lembrete saía por socket num minuto só: quem estava no balcão às 17h e
 * abriu o painel às 17h20 nunca via. A tela pergunta aqui ao abrir
 * (`GET /kanban-reminder/pending`), e a resposta é `null` na maior parte do
 * dia — lembrete desligado, dia que não é de lembrete, horário que ainda não
 * chegou, ou a pessoa já viu.
 *
 * - Antes do horário devolve `null`: quem abre o painel às 8h não recebe o
 *   aviso de ontem.
 * - Sem nada parado devolve `null` nos dois modos — o texto genérico só existe
 *   no disparo do horário, para quem está com o painel aberto.
 * - "Já viu" sai de `KanbanReminderEvents` (a tela registra `shown`).
 */
const AvisoPendenteDoLembreteService = async ({
  userId,
  companyId,
  agora = Date.now()
}: Entrada): Promise<Record<string, any> | null> => {
  const linhas = await Setting.findAll({
    where: { companyId, key: { [Op.like]: "lembreteKanban%" } },
    attributes: ["key", "value"]
  });
  const valor = (k: string) => linhas.find(l => l.key === k)?.value;

  const config = montarConfigDoLembrete({
    ativo: valor("lembreteKanbanAtivo"),
    horario: valor("lembreteKanbanHorario"),
    dias: valor("lembreteKanbanDias"),
    texto: valor("lembreteKanbanTexto")
  });
  if (!config.ativo) return null;

  const minutos = minutosDesdeOHorarioDeHoje(config, partesLocais(agora));
  if (minutos === null) return null;

  // Um minuto de folga: `partesLocais` trunca os segundos.
  const desde = new Date(agora - (minutos + 1) * 60 * 1000);
  const eventos = await KanbanReminderEvent.findAll({
    where: { companyId, userId, createdAt: { [Op.gte]: desde } },
    attributes: ["type", "createdAt"]
  });
  if (!aindaDeveVerHoje(eventos, agora)) return null;

  if (lerModoCards(valor("lembreteKanbanCards"))) {
    const avisos = await AvisosDeCardsDaEmpresaService({
      companyId,
      limiarBruto: valor("lembreteKanbanDiasParado"),
      ignoradasBruto: valor("lembreteKanbanColunasIgnoradas"),
      agora
    });
    return avisos.get(Number(userId)) || null;
  }

  const { payload, resumo } = await montarAvisoDoLembrete({
    companyId,
    texto: config.texto,
    limiarBruto: valor("lembreteKanbanDiasParado"),
    // Sem "já estava no aviso anterior": depois do disparo de hoje o último
    // envio É o de hoje, e toda linha sairia marcada.
    ultimoBruto: null,
    ignoradasBruto: valor("lembreteKanbanColunasIgnoradas"),
    agora
  });
  return resumo ? payload : null;
};

export default AvisoPendenteDoLembreteService;
