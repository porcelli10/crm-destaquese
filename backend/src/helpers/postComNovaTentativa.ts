import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import { logger } from "../utils/logger";

/**
 * `axios.post` que tenta de novo quando a falha é PASSAGEIRA.
 *
 * Os avisos ao agente de IA (mensagem recebida, `ticket.accepted`,
 * `ticket.closed`) saíam numa tentativa só. Um soluço de rede ou um 502 do
 * outro lado e o aviso se perdia sem volta: mensagem perdida é lead sem
 * resposta; `ticket.accepted` perdido é a IA respondendo por cima do atendente
 * que acabou de assumir.
 *
 * Só repete o que pode dar certo na segunda vez: sem resposta (rede, tempo
 * esgotado), 5xx e 429. Um 4xx é recusa do destino — repetir não muda nada.
 *
 * Repetir é seguro porque o agente descarta mensagem repetida pelo id dela, e
 * os eventos de atendimento (pausar/retomar) são idempotentes.
 */
const ESPERAS_MS = process.env.NODE_ENV === "test" ? [0, 0] : [2000, 6000];

const dormir = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const ehPassageira = (err: any): boolean => {
  const status = err?.response?.status;
  return !status || status >= 500 || status === 429;
};

const postComNovaTentativa = async (
  url: string,
  payload: unknown,
  config: AxiosRequestConfig = {},
  rotulo = "webhook"
): Promise<AxiosResponse> => {
  for (let tentativa = 0; ; tentativa += 1) {
    try {
      return await axios.post(url, payload, config);
    } catch (err: any) {
      if (!ehPassageira(err) || tentativa >= ESPERAS_MS.length) throw err;
      logger.warn(
        `${rotulo}: falha passageira (HTTP ${err?.response?.status || "sem resposta"}: ` +
          `${err?.message || err}), nova tentativa ${tentativa + 2}/${ESPERAS_MS.length + 1}`
      );
      await dormir(ESPERAS_MS[tentativa]);
    }
  }
};

export default postComNovaTentativa;
