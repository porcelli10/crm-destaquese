import { Op, Sequelize } from "sequelize";

import Contact from "../../models/Contact";
import Message from "../../models/Message";
import { logger } from "../../utils/logger";

import {
  condicaoDeContato,
  condicaoDeMensagem
} from "../../helpers/buscaDeAtendimentos";

/**
 * Quem a busca da aba Atendimentos alcança — resolvido ANTES da consulta
 * paginada.
 *
 * ## Por que não é um `include`, e esta é a correção que importa
 *
 * A busca colocava um `include` de `Message` com `where` na MESMA consulta
 * paginada. `Message` é `hasMany`, e com `subQuery: false` o `limit: 40` cai
 * sobre as **linhas do JOIN**, não sobre os atendimentos: um atendimento com
 * cinco mensagens contendo o termo ocupa cinco das 40 vagas.
 *
 * Medido na produção em 2026-09-10, buscando "maria" na IBTECH: a API devolveu
 * **15 cards** para um `limit` de 40, com `count: 251`. E o `offset` anda de 40
 * em 40 — então **~25 atendimentos por página eram pulados em silêncio**. O
 * contato que a pessoa procurava podia estar justamente ali, e é isso que se lê
 * como "a busca não acha".
 *
 * É a MESMA armadilha que as etiquetas já causaram nesta consulta em 2026-08-26
 * ("as 40 linhas viravam 13 cards... a lista se declara completa"), e a correção
 * é a mesma: resolver fora e filtrar por `id`.
 *
 * ## Contato primeiro, corpo depois
 *
 * Os dois conjuntos voltam SEPARADOS de propósito. Quem chama ordena os
 * atendimentos do contato na frente — sem isso, "Bombeiros Civis" e
 * "🧿🧿🧿🧿🧿" aparecem antes de metade das Marias, porque a ordem é
 * `updatedAt DESC` e o corpo casa muito mais que o nome (222 contra 64 no mesmo
 * teste).
 */
export interface IdsDaBusca {
  /** Contatos cujo nome/número casou. Vazio = ninguém. */
  contactIds: number[];
  /** Atendimentos em que o termo apareceu numa mensagem. */
  ticketIds: number[];
  /** `true` quando o corte abaixo foi atingido — a busca por corpo é parcial. */
  corpoCortado: boolean;
}

/**
 * Tetos.
 *
 * `CONTATOS` é generoso porque contato é pouco: "maria" casa ~60 numa base de
 * 17 mil. Um termo de uma letra casaria muito mais, e aí o teto é o que impede
 * um `IN (...)` de dezenas de milhares de ids.
 *
 * `TICKETS_POR_CORPO` é mais apertado, e é uma decisão de produto: buscar "ok"
 * casaria centenas de milhares de mensagens. Pega os atendimentos com atividade
 * mais RECENTE — que é a ordem em que a tela mostra de qualquer forma — e diz
 * quando cortou.
 */
const MAX_CONTATOS = 2000;
const MAX_TICKETS_POR_CORPO = 500;

const IdsDaBuscaDeAtendimentos = async ({
  companyId,
  termo
}: {
  companyId: number;
  termo: string;
}): Promise<IdsDaBusca> => {
  const vazio: IdsDaBusca = {
    contactIds: [],
    ticketIds: [],
    corpoCortado: false
  };

  const condicao = condicaoDeContato(termo);

  if (!condicao) return vazio;

  /*
   * ## O corpo da mensagem NÃO é normalizado por acento, e isso foi medido
   *
   * O reflexo é usar `colunaSemAcento` nos dois lugares. Medido na produção em
   * 2026-09-10, sobre as **481.830 mensagens** da IBTECH:
   *
   * | | tempo | atendimentos |
   * |---|---|---|
   * | `lower(body) LIKE` | **304 ms** | 222 |
   * | `translate(lower(body)) LIKE` | **1.993 ms** | 224 |
   *
   * **6,5x mais lento para achar 2 atendimentos a mais** — 0,9%. O `translate`
   * é chamado uma vez por linha e nenhum índice alcança nenhuma das duas
   * formas, então o custo é o scan inteiro pagando a função.
   *
   * No NOME o cálculo é o oposto e por isso ele continua normalizado: são 17 mil
   * contatos (não 480 mil mensagens), o custo é de 107 ms, e "joao" achava 19 de
   * 69 nomes — 50 contatos invisíveis, não dois.
   *
   * Consequência a saber: procurar "joão" no CORPO acha "joão" e não acha
   * "joao". É o comportamento que já existia; o que mudou foi o nome.
   */
  const condicaoDoCorpo = condicaoDeMensagem(termo);

  const [contatos, mensagens] = await Promise.all([
    Contact.findAll({
      where: { companyId, ...condicao },
      attributes: ["id"],
      limit: MAX_CONTATOS
    }),
    /*
     * Por PALAVRAS, como a busca do WhatsApp (pedido do Fabio em 2026-10-28):
     * todas as palavras na MESMA mensagem, em qualquer ordem. Antes era a
     * frase inteira, e "boleto pago" não achava "pago o boleto". O que evita
     * casar com tudo é exigir todas dentro de uma mensagem só, não do
     * atendimento inteiro. Procura também na transcrição do áudio, como a
     * lupa de dentro da conversa.
     */
    Message.findAll({
      where: {
        companyId,
        ...(condicaoDoCorpo || { id: null })
      },
      attributes: ["ticketId"],
      group: ["ticketId"],
      /*
       * `ticketId DESC` e não `max(createdAt) DESC`: os ids são sequenciais, então
       * a ordem é a mesma na prática, e medido dá no mesmo tempo — mas ordenar
       * pela chave do grupo não depende de calcular um agregado para depois
       * ordenar por ele. O que importa é que o corte pegue os atendimentos mais
       * RECENTES, e não 500 quaisquer.
       */
      order: [["ticketId", "DESC"]],
      limit: MAX_TICKETS_POR_CORPO
    })
  ]);

  const contactIds = contatos.map(c => c.id);
  const ticketIds = mensagens.map(m => m.ticketId);

  if (contactIds.length === MAX_CONTATOS) {
    logger.info(
      `[busca] empresa ${companyId}: o termo "${termo}" casou ${MAX_CONTATOS}+ contatos; a lista foi cortada`
    );
  }

  return {
    contactIds,
    ticketIds,
    corpoCortado: ticketIds.length === MAX_TICKETS_POR_CORPO
  };
};

export default IdsDaBuscaDeAtendimentos;
