import Whatsapp from "../../models/Whatsapp";
import {
  HISTORICO,
  ESTADOS_DEFINITIVOS,
  janelaAberta
} from "../../helpers/historySync";

export interface EstadoDoHistorico {
  /** A conexão sequer pode ter histórico? (canal oficial + Coexistência) */
  aplicavel: boolean;
  status: string;
  /** Dá para pedir agora? É isto que decide se a tela mostra o botão. */
  podePedir: boolean;
  janelaAberta: boolean;
  /** Quando a janela de 24h fecha (ISO), para a tela dizer quanto falta. */
  expiraEm: string | null;
  requestedAt: Date | null;
}

/**
 * Diz em que pé está a importação do histórico de uma conexão.
 *
 * **A regra mora aqui, não na tela.** Quem decide se ainda dá para pedir é o
 * mesmo lugar que sabe quais estados são definitivos (`PedirDadosDoAppService`
 * usa as mesmas constantes): duas implementações divergiriam, e a divergência
 * apareceria como um botão que aparece na tela e não faz nada — ou, pior, que
 * some quando ainda daria tempo.
 */
const EstadoDoHistoricoService = (whatsapp: Whatsapp): EstadoDoHistorico => {
  const aplicavel =
    whatsapp.channel === "official" && !!whatsapp.officialCoexistence;

  const status = whatsapp.historySyncStatus || HISTORICO.NAO_PEDIDO;
  const aberta = janelaAberta(whatsapp.createdAt);

  const expiraEm = whatsapp.createdAt
    ? new Date(
        new Date(whatsapp.createdAt).getTime() + 24 * 60 * 60 * 1000
      ).toISOString()
    : null;

  return {
    aplicavel,
    status,
    podePedir:
      aplicavel &&
      aberta &&
      !ESTADOS_DEFINITIVOS.includes(status) &&
      !!whatsapp.officialPhoneNumberId &&
      !!whatsapp.officialAccessToken,
    janelaAberta: aberta,
    expiraEm,
    requestedAt: whatsapp.historySyncRequestedAt || null
  };
};

export default EstadoDoHistoricoService;
