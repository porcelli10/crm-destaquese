import MaposIntegration from "../../models/MaposIntegration";
import { chamarJson } from "./maposClient";
import {
  ehDoTelefone,
  numeroDaOs,
  osParaOAgente,
  OsParaOAgente,
  soDigitos
} from "../../helpers/osDoMapos";
import { logger } from "../../utils/logger";

/**
 * Quantas O.S. pedir por pagina na busca POR NUMERO.
 *
 * Fica pequeno de proposito: a lista vem em id decrescente e o cliente
 * pergunta de uma O.S. recente, entao quase sempre ela esta na PRIMEIRA
 * pagina. Medido na RaphaTech em 2026-09-02: `rows=100` responde em ~870 ms e
 * `rows=500` em ~3 s. Pedir 500 aqui pagaria 3 s para achar algo que costuma
 * estar nos primeiros 100.
 */
const POR_PAGINA = 100;

/**
 * Teto de paginas. 100 x 20 = 2.000 O.S. para tras.
 *
 * Existe porque a lista NAO tem filtro por numero (ver `maposClient`): a busca
 * e paginar ate passar do alvo. Sem teto, um numero inventado varreria o
 * historico inteiro da loja a cada pergunta.
 */
const MAXIMO_DE_PAGINAS = 20;

/**
 * A janela da busca POR TELEFONE: as N O.S. mais recentes, numa chamada so.
 *
 * ## Por que uma chamada grande, e nao a paginacao da busca por numero
 *
 * A busca por numero pode parar cedo — a lista vem em id decrescente, entao
 * passou do alvo, acabou. **A busca por telefone nao tem parada**: o cliente
 * pode ter uma O.S. em qualquer ponto do historico, entao seria preciso ler
 * tudo de qualquer jeito. Medido na RaphaTech (391 O.S.): 4 paginas de 100
 * custam ~3,6 s em quatro idas ao servidor deles, e `rows=500` traz as mesmas
 * 391 em UMA ida de ~3,0 s.
 *
 * ## E por que 500, e nao "tudo"
 *
 * O custo e linear (~7,7 ms por O.S. medidos), e isto roda DENTRO do turno,
 * com o cliente esperando no WhatsApp — a ferramenta do agente desiste em
 * 12 s. Numa loja com 2.000 O.S., "tudo" seria ~15 s e a resposta nunca
 * chegaria.
 *
 * O corte cai no lugar certo porque a ordem e decrescente: sao as 500 O.S.
 * MAIS RECENTES. Quem pergunta "esta pronto?" pergunta de uma O.S. recente; e
 * quem tem o numero de uma antiga continua alcancando 2.000 pela busca por
 * numero, que pagina.
 */
const JANELA_DO_TELEFONE = 500;

/**
 * Quantas O.S. do cliente cabem numa resposta de WhatsApp.
 *
 * Medido na RaphaTech: dos 269 telefones com O.S., **268 tem 5 ou menos**
 * (191 tem uma so). O unico acima e um cliente com 10 O.S. abertas no mesmo
 * dia — e para ele a resposta diz o total, entao nada some calado: o agente
 * fala "voce tem 10 O.S.; as 5 mais recentes sao...".
 */
const MAXIMO_NA_LISTA = 5;

export type MotivoDaFalha =
  | "sem_integracao"
  | "desligada"
  | "nao_encontrada"
  | "sem_os_no_telefone"
  | "erro_no_inforos";

export interface ResultadoDaConsulta {
  ok: boolean;
  /** Busca por NUMERO: a O.S. pedida. */
  os?: OsParaOAgente;
  /** Busca por TELEFONE: as mais recentes do cliente. */
  lista?: OsParaOAgente[];
  /** Quantas o telefone tem ao todo — a `lista` pode estar cortada. */
  total?: number;
  motivo?: MotivoDaFalha;
  detalhe?: string;
}

/**
 * A O.S. que o cliente pediu pelo NUMERO.
 *
 * ## `nao_encontrada` cobre DOIS casos, de proposito
 *
 * A O.S. que nao existe e a O.S. que existe e e de outra pessoa devolvem a
 * MESMA resposta. Distinguir as duas transformaria a rota num confirmador: com
 * numeros sequenciais, quem quisesse saber quantas O.S. a loja tem — ou se um
 * numero especifico existe — bastaria comparar as duas mensagens.
 */
const porNumero = async (
  integracao: MaposIntegration,
  companyId: number,
  alvo: number,
  telefone: unknown
): Promise<ResultadoDaConsulta> => {
  for (let pagina = 1; pagina <= MAXIMO_DE_PAGINAS; pagina++) {
    // eslint-disable-next-line no-await-in-loop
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
};

/**
 * As O.S. do telefone de quem esta perguntando.
 *
 * ## Isto NAO afrouxa a regra de dono — ela virou a propria busca
 *
 * Na busca por numero o telefone e a TRAVA: os numeros de O.S. sao
 * sequenciais, e sem conferir o dono qualquer um digitaria "382" e receberia o
 * aparelho e o valor de outra pessoa. Aqui o telefone e o CRITERIO: so sai o
 * que ja e do proprio numero, e telefone nao se adivinha por sequencia.
 *
 * A defesa que sustenta isso mora no AGENTE: o telefone vem do `ctx.telefone`
 * — a conversa em que a mensagem chegou —, nunca de um argumento que o modelo
 * (ou um cliente esperto pedindo "consulte as O.S. do numero tal") possa
 * escolher.
 */
const porTelefone = async (
  integracao: MaposIntegration,
  companyId: number,
  telefone: unknown
): Promise<ResultadoDaConsulta> => {
  /*
   * Sem telefone legivel nao ha o que procurar — e a chamada custa ~3 s no
   * servidor da loja. O `ehDoTelefone` recusaria tudo depois de qualquer
   * forma; sair antes so evita pagar por uma resposta que ja se conhece.
   */
  if (!soDigitos(telefone)) return { ok: false, motivo: "sem_os_no_telefone" };

  const resposta = await chamarJson(integracao, "os/all", {
    page: 1,
    rows: JANELA_DO_TELEFONE
  });

  const registros: any[] = resposta?.records || [];
  const naBase = Number(resposta?.total) || registros.length;

  /*
   * O primeiro sintoma de a janela ficar pequena e silencioso: a O.S. do
   * cliente simplesmente nao aparece, e a resposta e "nao encontrei nenhuma" —
   * indistinguivel de quem nunca teve O.S. Esta linha e o unico aviso.
   */
  if (naBase > registros.length) {
    logger.info(
      `[mapos] empresa ${companyId}: a loja tem ${naBase} O.S.; a busca por telefone olhou as ${registros.length} mais recentes`
    );
  }

  const doCliente = registros
    .filter(r => ehDoTelefone(r.wppCliente, telefone))
    // A ordem ja vem decrescente, mas ordenar aqui deixa de depender disso.
    .sort((a, b) => Number(b.idOs) - Number(a.idOs));

  if (!doCliente.length) return { ok: false, motivo: "sem_os_no_telefone" };

  /*
   * A ordem e por id (a mais recente primeiro), e NAO "as em aberto primeiro".
   *
   * Separar aberta de concluida exigiria uma lista de status escrita aqui, e a
   * lista e DA LOJA: na RaphaTech sao "Entrada", "Orcamento", "Andamento",
   * "Aberto", "Concluido" e "Finalizado" — nomes que o MapOS deixa renomear e
   * acrescentar. Uma lista cravada erraria calada na proxima instalacao, e
   * errar aqui e apontar como "em andamento" a O.S. errada. O id nao depende
   * do vocabulario de ninguem.
   */
  return {
    ok: true,
    lista: doCliente.slice(0, MAXIMO_NA_LISTA).map(osParaOAgente),
    total: doCliente.length
  };
};

/**
 * O status das O.S. de um cliente, para o agente de IA responder.
 *
 * Com `numero`, devolve aquela O.S. — conferindo que ela e do telefone que
 * perguntou. Sem `numero`, devolve as O.S. DAQUELE TELEFONE: e o caso do
 * cliente que nao sabe (ou nao guardou) o numero, que antes so tinha como
 * saida ser transferido para um atendente.
 *
 * Numero ILEGIVEL cai na busca por telefone de proposito. Quem escreve "quero
 * saber da minha ordem" quer a mesma coisa que quem nao escreve numero nenhum;
 * responder "nao entendi o numero" seria devolver um erro a quem fez a
 * pergunta certa.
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
  numero?: unknown;
  telefone: unknown;
}): Promise<ResultadoDaConsulta> => {
  const alvo = numeroDaOs(numero);

  const integracao = await MaposIntegration.findOne({ where: { companyId } });

  if (!integracao) return { ok: false, motivo: "sem_integracao" };
  if (!integracao.active) return { ok: false, motivo: "desligada" };

  try {
    return alvo
      ? await porNumero(integracao, companyId, alvo, telefone)
      : await porTelefone(integracao, companyId, telefone);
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
