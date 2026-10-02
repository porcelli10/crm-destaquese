import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import ControlarAgenteDeIaService from "./ControlarAgenteDeIaService";
import { logger } from "../../utils/logger";

/**
 * Chave por empresa. Vazia ou diferente de "enabled" = desligado: o
 * `/encerrar` sai para o cliente como qualquer texto, que é o comportamento
 * de sempre.
 */
export const CHAVE_COMANDO_ENCERRAR = "comandoEncerrarDevolveAgente";

/** O comando, fixo para todas as empresas. */
export const COMANDO_ENCERRAR = "/encerrar";

/**
 * O texto digitado no painel é o comando `/encerrar`?
 *
 * O painel antepõe a assinatura do atendente (`*Fulano:*\n`) quando "Assinar"
 * está ligado — ela é ignorada. Fora isso, tem que ser SÓ o comando (caixa e
 * espaços nas pontas não importam): "/encerrar amanhã" é texto para o cliente.
 */
export const ehComandoEncerrar = (body: unknown): boolean => {
  if (typeof body !== "string") return false;
  const semAssinatura = body.replace(/^\s*\*[^*\n]{1,80}:\*\s*\n/, "");
  return semAssinatura.trim().toLowerCase() === COMANDO_ENCERRAR;
};

interface Resultado {
  /** Era o comando com o recurso ligado — NADA deve ir para o WhatsApp. */
  interceptado: boolean;
  /** O `agent.resume` saiu para o agente da conexão? */
  despachado?: boolean;
  /** Por que não saiu (vai para o aviso na tela do atendente). */
  motivo?: string;
}

/**
 * `/encerrar` no painel devolve o contato ao agente de IA **sem mandar nada
 * ao cliente**.
 *
 * ## Por que no CRM e não no agente
 *
 * O agente já aceita uma "mensagem padrão de despausar" (`msgDespausar`), mas
 * ela só chega lá como `fromMe` — DEPOIS de o WhatsApp entregar ao cliente.
 * Um comando que o cliente não pode ver só existe se for barrado antes do
 * envio, e o envio do painel passa por aqui.
 *
 * ## Só devolve ao agente
 *
 * Não fecha o ticket nem muda de aba (decisão do Fabio, 2026-10-02): quem
 * quer encerrar o atendimento já tem o "Finalizar", que também retoma o
 * agente. A retomada vai pelo mesmo `agent.resume` da automação do Kanban —
 * só para o agente da conexão do atendimento, com etiqueta "IA Pausada" e
 * fila de retentativa do lado de lá.
 *
 * ## Detalhes
 *
 * - **Por empresa, nasce desligado.** Ligar muda o significado de um texto que
 *   hoje sai para o cliente.
 * - **Interceptado mesmo se a retomada falhar.** O atendente digitou um
 *   comando; mandar "/encerrar" ao cliente seria o pior dos dois mundos. O
 *   motivo volta para o painel avisar.
 * - **NUNCA lança.** Erro lendo a configuração = desligado (o texto segue o
 *   caminho normal).
 */
const ComandoEncerrarService = async (
  ticketId: number,
  companyId: number,
  body: unknown
): Promise<Resultado> => {
  if (!ehComandoEncerrar(body)) return { interceptado: false };

  try {
    const setting = await ListSettingsServiceOne({
      companyId,
      key: CHAVE_COMANDO_ENCERRAR
    });
    if (setting?.value !== "enabled") return { interceptado: false };
  } catch (erro: any) {
    logger.warn(
      `[/encerrar] não leu a configuração (empresa ${companyId}): ${erro?.message}`
    );
    return { interceptado: false };
  }

  const r = await ControlarAgenteDeIaService({
    ticketId,
    companyId,
    acao: "retomar",
    automacao: "comando /encerrar"
  });

  return { interceptado: true, despachado: r.despachado, motivo: r.motivo };
};

export default ComandoEncerrarService;
