import MaposIntegration from "../../models/MaposIntegration";
import { chamarJson } from "./maposClient";
import {
  ehDoTelefone,
  numeroDaOs,
  osParaOAgente,
  OsParaOAgente
} from "../../helpers/osDoMapos";
import { logger } from "../../utils/logger";

/** Quantas O.S. pedir por pagina. */
const POR_PAGINA = 100;

/**
 * Teto de paginas. 100 x 20 = 2.000 O.S. para tras.
 *
 * Existe porque a lista NAO tem filtro por numero (ver `maposClient`): a busca
 * e paginar ate passar do alvo. Sem teto, um numero inventado varreria o
 * historico inteiro da loja a cada pergunta.
 */
const MAXIMO_DE_PAGINAS = 20;

export type MotivoDaFalha =
  | "sem_integracao"
  | "desligada"
  | "numero_invalido"
  | "nao_encontrada"
  | "erro_no_inforos";

export interface ResultadoDaConsulta {
  ok: boolean;
  os?: OsParaOAgente;
  motivo?: MotivoDaFalha;
  detalhe?: string;
}

/**
 * O status de UMA O.S., para o agente responder ao cliente.
 *
 * ## `nao_encontrada` cobre DOIS casos, de proposito
 *
 * A O.S. que nao existe e a O.S. que existe e e de outra pessoa devolvem a
 * MESMA resposta. Distinguir as duas transformaria a rota num confirmador: com
 * numeros sequenciais, quem quisesse saber quantas O.S. a loja tem — ou se um
 * numero especifico existe — bastaria comparar as duas mensagens.
 *
 * Nunca lanca: quem chama e a rota que o agente de IA consome, e um erro nao
 * tratado viraria 500 no meio de uma conversa com o cliente.
 */
const BuscarOsService = async ({
  companyId,
  numero,
  telefone
}: {
  companyId: number;
  numero: unknown;
  telefone: unknown;
}): Promise<ResultadoDaConsulta> => {
  const alvo = numeroDaOs(numero);

  if (!alvo) {
    return { ok: false, motivo: "numero_invalido" };
  }

  const integracao = await MaposIntegration.findOne({ where: { companyId } });

  if (!integracao) return { ok: false, motivo: "sem_integracao" };
  if (!integracao.active) return { ok: false, motivo: "desligada" };

  try {
    for (let pagina = 1; pagina <= MAXIMO_DE_PAGINAS; pagina++) {
      const resposta = await chamarJson(integracao, "os/all", {
        page: pagina,
        rows: POR_PAGINA
      });

      const registros: any[] = resposta?.records || [];

      if (!registros.length) break;

      const achada = registros.find(r => Number(r.idOs) === alvo);

      if (achada) {
        /*
         * A conferencia de dono. Ver `ehDoTelefone` para o porque — e repare
         * que a resposta e a mesma de "nao existe".
         */
        if (!ehDoTelefone(achada.wppCliente, telefone)) {
          logger.info(
            `[mapos] empresa ${companyId}: O.S. ${alvo} pedida por telefone que nao e o dono`
          );
          return { ok: false, motivo: "nao_encontrada" };
        }

        return { ok: true, os: osParaOAgente(achada) };
      }

      /*
       * A lista vem em id DECRESCENTE. Passou do alvo, ele nao esta na base —
       * seguir paginando so gastaria chamadas no servidor deles.
       */
      const menorDaPagina = Math.min(...registros.map(r => Number(r.idOs)));

      if (menorDaPagina < alvo) break;
    }

    return { ok: false, motivo: "nao_encontrada" };
  } catch (err: any) {
    logger.error(`[mapos] empresa ${companyId}: ${err.message}`);

    return {
      ok: false,
      motivo: "erro_no_inforos",
      detalhe: err.message
    };
  }
};

export default BuscarOsService;
