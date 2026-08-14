import * as Sentry from "@sentry/node";

import { logger } from "../utils/logger";

const TENTATIVAS_PADRAO = 3;
const ESPERAS_PADRAO = [500, 1500];

const esperar = (ms: number): Promise<void> =>
  new Promise(resolve => {
    setTimeout(resolve, ms);
  });

/**
 * Falha que NÃO melhora tentando de novo: o outro lado respondeu e disse não
 * (mídia apagada, token sem acesso, id inválido). Insistir nesses casos só
 * gasta a janela de validade da URL, que costuma ser curta.
 *
 * Não ter resposta HTTP nenhuma é o caso oposto — DNS, conexão recusada,
 * `AggregateError` —, e é justamente o que a retentativa existe para cobrir.
 * 408 e 429 vêm com resposta, mas são transitórios por definição.
 */
export const ehFalhaDefinitiva = (err: any): boolean => {
  const status = err?.response?.status;
  if (!status) return false;
  if (status === 408 || status === 429) return false;
  return status >= 400 && status < 500;
};

interface OpcoesDeRetentativa {
  /** Aparece no log. Ex.: `mídia oficial 123` */
  descricao: string;
  tentativas?: number;
  /** Espera antes de cada nova tentativa. */
  esperas?: number[];
}

/**
 * Roda `operacao` até `tentativas` vezes e devolve `null` quando desiste.
 *
 * Existe porque desistir na primeira falha de rede PERDE a mídia para sempre:
 * a mensagem é gravada sem `mediaUrl` (vira um balão vazio na conversa), as
 * URLs de mídia da Meta expiram em minutos e o id não fica guardado em lugar
 * nenhum para uma segunda chance. Medido em produção em 2026-08-14: 2 perdas
 * por dia, todas `AggregateError` — falha de rede ao alcançar o
 * `lookaside.fbsbx.com`, o tipo que a tentativa seguinte resolve.
 *
 * As esperas são curtas de propósito. A URL expira, e o webhook já respondeu
 * 200 à Meta antes disto rodar (o controller processa fora da requisição) — o
 * que não pode é a retentativa arrastar a mensagem por tempo demais e ainda
 * assim chegar tarde.
 *
 * `operacao` devolvendo `null` é resultado legítimo, não falha: sai na hora,
 * sem retentativa.
 */
export const comRetentativaDeRede = async <T>(
  operacao: () => Promise<T | null>,
  opcoes: OpcoesDeRetentativa
): Promise<T | null> => {
  const tentativas = opcoes.tentativas ?? TENTATIVAS_PADRAO;
  const esperas = opcoes.esperas ?? ESPERAS_PADRAO;

  for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
    try {
      const resultado = await operacao();

      if (resultado !== null && tentativa > 1) {
        logger.info(
          `${opcoes.descricao}: concluído na tentativa ${tentativa} de ${tentativas}`
        );
      }
      return resultado;
    } catch (err) {
      const ultima = tentativa === tentativas;

      if (ehFalhaDefinitiva(err) || ultima) {
        Sentry.captureException(err);
        logger.error(
          `${opcoes.descricao}: falhou na tentativa ${tentativa} de ${tentativas}, desistindo: ${err}`
        );
        return null;
      }

      logger.warn(
        `${opcoes.descricao}: falhou na tentativa ${tentativa} de ${tentativas}, tentando de novo: ${err}`
      );
      await esperar(esperas[tentativa - 1] ?? esperas[esperas.length - 1]);
    }
  }

  return null;
};
