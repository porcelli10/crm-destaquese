import {
  normalizarMarcador,
  podeSerMarcador
} from "../../helpers/marcadorDeOrigem";
import { extrairCodigo } from "../../helpers/codigoDeOrigem";
import { regrasDaEmpresa } from "./cacheDeRegras";
import { lerClique, marcarCliqueComoConversa } from "./cliquesDeOrigem";
import AplicarOrigemAoTicketService, {
  origemDaRegra,
  origemDoClique,
  OrigemAAplicar
} from "./AplicarOrigemAoTicketService";
import { logger } from "../../utils/logger";

/**
 * O gancho ao vivo: a mensagem que acabou de chegar identifica a origem?
 *
 * Chamado pelos webhooks de entrada de cada canal — o mesmo padrão do
 * `deveAplicarAck`, que também é uma regra só aplicada em vários lugares. Não
 * fica no `CreateMessageService` porque ele também grava mensagem ENVIADA e é
 * o caminho do histórico importado da Coexistência: 180 dias de conversa
 * antiga passariam pelo detector.
 *
 * ## Duas fontes, e a ordem entre elas é o desenho
 *
 * 1. **Código + clique registrado.** É a melhor informação que existe: traz o
 *    `gclid` e o NOME da campanha vindo do Google, não um rótulo digitado à
 *    mão. Vence tudo.
 * 2. **Frase confirmada.** Não tem `gclid`, mas tem o rótulo que uma pessoa
 *    escolheu, e cobre todo mundo que ainda não instalou o código na landing.
 * 3. **Código sem clique registrado.** Último recurso: sabemos que veio de um
 *    link marcado e mais nada.
 *
 * O 3 vem DEPOIS do 2 de propósito. Quando o Redis expira ou está fora, o
 * código sozinho diria "outra origem" e apagaria uma frase que identificava a
 * campanha perfeitamente — trocaria informação boa por ruim.
 *
 * ## A ordem dos filtros é o resto do desenho
 *
 * Comprimento em memória → código por regex em memória → regras em cache →
 * só então uma escrita. Invertendo, cada uma das centenas de milhares de
 * mensagens recebidas custaria uma consulta.
 *
 * ## Vale para qualquer mensagem recebida, não só a primeira
 *
 * Saber se é a primeira custaria uma consulta — justamente o que a ordem acima
 * evita. E não precisa: o índice único em `ticketId` faz a primeira valer, e
 * medido na produção 98% dos marcadores já são a 1ª mensagem. Os outros 2% são
 * o mesmo cliente clicando no link de novo, que é origem legítima.
 *
 * Nunca lança.
 */
const DetectarOrigemDoLeadService = async (
  ticketId: number,
  companyId: number,
  corpo?: string | null
): Promise<void> => {
  try {
    if (!ticketId || !companyId) return;

    const codigo = extrairCodigo(corpo);

    // Sem código e sem tamanho de frase, não há nada a procurar — e este é o
    // caminho da esmagadora maioria das mensagens.
    if (!codigo && !podeSerMarcador(corpo)) return;

    let origem: OrigemAAplicar | null = null;
    // O código chegou numa conversa: o clique virou atendimento, mesmo que a
    // origem acabe vindo da frase ou do referral da Meta.
    if (codigo) await marcarCliqueComoConversa(companyId, codigo, ticketId);

    // 1. Código com clique registrado: a melhor fonte.
    if (codigo) {
      const clique = await lerClique(companyId, codigo);
      if (clique) origem = origemDoClique(codigo, clique);
    }

    // 2. Frase confirmada. O `normalizarMarcador` já remove o código, então a
    //    frase continua casando mesmo com o código colado nela.
    if (!origem && podeSerMarcador(corpo)) {
      const regras = await regrasDaEmpresa(companyId);
      const regra = regras.get(normalizarMarcador(corpo));
      if (regra) origem = origemDaRegra(regra);
    }

    // 3. Código sem clique: sabemos que veio de link marcado, e nada mais.
    if (!origem && codigo) origem = origemDoClique(codigo, null);

    if (!origem) return;

    await AplicarOrigemAoTicketService([ticketId], companyId, origem);

    logger.info(
      `Origem do lead: ticket ${ticketId} veio de ${origem.plataforma}${
        origem.campanha ? ` (${origem.campanha})` : ""
      }${origem.clickId ? " [com gclid]" : ""}`
    );
  } catch (err) {
    logger.error(`Falha ao detectar a origem do ticket ${ticketId}: ${err}`);
  }
};

export default DetectarOrigemDoLeadService;
