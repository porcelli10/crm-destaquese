import MetaConversionConfig from "../../models/MetaConversionConfig";
import { colunaEhDeAgendamento, colunaEhDeFechamento } from "../../helpers/colunaDoCard";
import { modoDeEnvio, nomeDoEventoNoModo } from "./metaConversionsApi";
import { EVENTO_DE_AGENDAMENTO } from "./SendTicketLeadConversionService";

/** Evento que o sistema devolve à Meta no fechamento com valor. */
export const EVENTO_DE_FECHAMENTO = "Purchase";

export interface ConversaoAutomatica {
  /** Nome que a Meta recebe (já no modo do pixel: LeadSubmitted vira CompleteRegistration no modo CRM). */
  evento: string;
  /** Nomes que, escolhidos numa automação "Disparar conversão", repetem este envio. */
  equivalentes: string[];
  quando: string;
}

export interface ConversoesDaColuna {
  agendamento: boolean;
  fechamento: boolean;
  pixel: { id: number; name: string | null; datasetId: string; sendMode: string } | null;
  conversoes: ConversaoAutomatica[];
}

/**
 * O que o SISTEMA já envia à Meta quando um card entra nesta coluna — sem
 * automação nenhuma.
 *
 * Existe para o painel de automações avisar. O envio automático
 * (`SendTicketLeadConversionService` no agendamento, `SendTicketConversionService`
 * no fechamento) é invisível na tela: quem monta uma automação "Disparar
 * conversão (Meta)" na coluna Fechado não tem como saber que o Purchase já
 * saiu pelo código, e a Meta conta a venda duas vezes — os dois envios têm
 * `event_id` diferentes, então a deduplicação dela não pega. Foi o caso da
 * Destaque-se em 07/11/2026 (automação 270 religada por engano).
 *
 * Coluna sem papel de agendamento nem de fechamento devolve a lista vazia: ali
 * a automação é o único jeito de enviar, e o aviso não aparece.
 *
 * O pixel é "o ativo" com a MESMA busca dos serviços de envio (`findOne` por
 * empresa e `active`), para o aviso nomear o destino que o código vai usar.
 */
const ConversoesAutomaticasDaColunaService = async (
  tagId: number,
  companyId: number
): Promise<ConversoesDaColuna> => {
  const [agendamento, fechamento] = await Promise.all([
    colunaEhDeAgendamento(tagId, companyId),
    colunaEhDeFechamento(tagId, companyId)
  ]);

  const config =
    agendamento || fechamento
      ? await MetaConversionConfig.findOne({ where: { companyId, active: true } })
      : null;
  const modo = modoDeEnvio(config?.sendMode);

  const conversoes: ConversaoAutomatica[] = [];
  if (agendamento) {
    conversoes.push({
      evento: nomeDoEventoNoModo(EVENTO_DE_AGENDAMENTO, modo),
      equivalentes: [EVENTO_DE_AGENDAMENTO, nomeDoEventoNoModo(EVENTO_DE_AGENDAMENTO, "crm")],
      quando:
        'quando o card entra nesta coluna ou quando o campo "Data de agendamento" é preenchido'
    });
  }
  if (fechamento) {
    conversoes.push({
      evento: EVENTO_DE_FECHAMENTO,
      equivalentes: [EVENTO_DE_FECHAMENTO],
      quando: "quando o card entra nesta coluna com valor, ou quando o valor é lançado depois"
    });
  }

  return {
    agendamento,
    fechamento,
    pixel: config
      ? {
          id: config.id,
          name: config.name || null,
          datasetId: config.datasetId,
          sendMode: modo
        }
      : null,
    conversoes
  };
};

export default ConversoesAutomaticasDaColunaService;
