import { logger } from "../utils/logger";

/*
 * Repete o processamento quando o erro é o BANCO FORA DO AR — e só nesse caso.
 *
 * O webhook da Meta responde 200 antes de processar (ela exige resposta
 * rápida), então um erro no processamento não volta para ela e ela não
 * reentrega. Em 2026-10-16 o Postgres ficou ~1,5 min inalcançável num
 * reinício e 21 eventos se perderam assim, com `ENOTFOUND postgres` no log.
 *
 * Só erro de CONEXÃO repete: nele a consulta nem chegou ao banco, então não há
 * metade do trabalho feita. Erro de dado (constraint, valor inválido) repetiria
 * igual, e repetir um processamento que já mandou algo para fora duplicaria o
 * envio. As esperas somam ~4 min — mais que um reinício do banco, menos que o
 * suficiente para empilhar trabalho sem fim.
 */
const ESPERAS_MS = [5_000, 15_000, 30_000, 60_000, 120_000];

export const ehBancoForaDoAr = (err: any): boolean => {
  const nome = String(err?.name || "");
  const texto = `${err?.message || ""} ${err?.parent?.code || ""} ${
    err?.original?.code || ""
  }`;
  return (
    /Sequelize(Connection|HostNotFound|HostNotReachable|ConnectionRefused|ConnectionTimedOut|ConnectionAcquireTimeout)Error/.test(
      nome
    ) || /ENOTFOUND|ECONNREFUSED|ECONNRESET|EHOSTUNREACH/.test(texto)
  );
};

const esperar = (ms: number) => new Promise(r => setTimeout(r, ms));

export const retentarSeBancoCair = async <T>(
  rotulo: string,
  fn: () => Promise<T>,
  esperas: number[] = ESPERAS_MS
): Promise<T> => {
  for (let tentativa = 0; ; tentativa += 1) {
    try {
      return await fn();
    } catch (err) {
      if (!ehBancoForaDoAr(err) || tentativa >= esperas.length) throw err;
      logger.warn(
        `${rotulo}: banco fora do ar (${err}); tentativa ${tentativa + 2} em ${
          esperas[tentativa] / 1000
        }s`
      );
      await esperar(esperas[tentativa]);
    }
  }
};

export default retentarSeBancoCair;
