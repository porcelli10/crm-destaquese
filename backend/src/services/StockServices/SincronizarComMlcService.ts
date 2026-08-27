import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import {
  listarProdutos,
  MAX_POR_PAGINA,
  motivoDoErro
} from "./minhaLojaConectadaApi";
import { normalizarProdutoExterno, ProdutoExterno } from "./produtoExterno";
import SincronizarEstoqueService, {
  ResumoDaSincronizacao
} from "./SincronizarEstoqueService";
import { buscarIntegracao } from "./StockIntegrationService";

/*
 * Puxa o catálogo inteiro do Minha Loja Conectada e joga no núcleo de
 * sincronização — o mesmo que a planilha usa.
 *
 * ## É polling, e não tem como ser outra coisa
 *
 * A API deles não tem webhook: nada avisa o CRM quando uma venda baixa uma
 * peça lá. Então ou alguém aperta "Sincronizar", ou um job faz isso de tempos
 * em tempos. Entre uma rodada e outra o saldo daqui está atrasado, e isso é
 * estrutural — não é defeito a corrigir.
 *
 * ## Paginação com teto
 *
 * `per_page` máximo é 200 (está na doc). O laço para quando a página vem
 * vazia, quando passa da `last_page` informada ou quando bate o teto de
 * páginas — sem o teto, uma API que ignorasse o parâmetro `page` devolveria a
 * primeira página para sempre e o processo giraria até o timeout.
 */

const MAX_PAGINAS = 200; // 200 páginas x 200 itens = 40.000 produtos

interface Request {
  companyId: number;
  userId?: number | null;
  simular?: boolean;
}

export interface ResumoDaSincronizacaoMlc extends ResumoDaSincronizacao {
  paginas: number;
  /** Quantos vieram da API, antes de qualquer filtro nosso. */
  recebidos: number;
}

const SincronizarComMlcService = async ({
  companyId,
  userId = null,
  simular = false
}: Request): Promise<ResumoDaSincronizacaoMlc> => {
  const integracao = await buscarIntegracao(companyId);

  if (!integracao || !integracao.baseUrl || !integracao.token) {
    throw new AppError(
      "Conecte o Minha Loja Conectada antes de sincronizar: falta o endereço ou o token."
    );
  }

  const itens: ProdutoExterno[] = [];
  let pagina = 1;
  let paginas = 0;

  try {
    for (; pagina <= MAX_PAGINAS; pagina += 1) {
      const resposta = await listarProdutos({
        baseUrl: integracao.baseUrl,
        token: integracao.token,
        page: pagina,
        perPage: MAX_POR_PAGINA
      });

      paginas += 1;
      if (!resposta.itens.length) break;

      resposta.itens.forEach(bruto => {
        itens.push(normalizarProdutoExterno(bruto));
      });

      if (resposta.ultimaPagina && pagina >= resposta.ultimaPagina) break;

      /*
       * Sem `last_page` (a API pode devolver array puro), o fim é a página
       * incompleta. Uma página cheia sem meta nenhuma manda continuar.
       */
      if (!resposta.ultimaPagina && resposta.itens.length < MAX_POR_PAGINA) {
        break;
      }
    }
  } catch (err: any) {
    const motivo = motivoDoErro(err);
    logger.error(
      `[MLC] empresa ${companyId}: falha na página ${pagina} — ${motivo}`
    );

    /*
     * A falha é gravada ANTES de subir: sem isso a tela mostraria só o toast
     * de erro, que some, e quem abrisse a tela depois veria uma integração
     * aparentemente saudável com o saldo parado.
     */
    await integracao.update({ lastError: motivo });

    /*
     * Nada é gravado com sincronização incompleta. Meia paginação faria o
     * catálogo inteiro que ficou de fora aparecer em `naoVieram` — e, pior,
     * se um dia alguém ligar a desativação automática em cima desse número,
     * uma falha de rede apagaria o catálogo da loja.
     */
    throw new AppError(motivo);
  }

  const resumo = await SincronizarEstoqueService({
    companyId,
    itens,
    origem: "minhalojaconectada",
    userId,
    atualizarPrecos: integracao.updatePrices,
    atualizarNomes: integracao.updateNames,
    criarNovos: integracao.createMissing,
    simular
  });

  const completo: ResumoDaSincronizacaoMlc = {
    ...resumo,
    paginas,
    recebidos: itens.length
  };

  if (!simular) {
    await integracao.update({
      lastSyncAt: new Date(),
      lastError: null,
      lastResult: JSON.stringify(completo)
    });
  }

  return completo;
};

export default SincronizarComMlcService;
