import AppError from "../../errors/AppError";
import { decifrar } from "../../helpers/segredoDeIntegracao";
import { logger } from "../../utils/logger";
import { ProdutoExterno } from "./produtoExterno";
import SincronizarEstoqueService, {
  ResumoDaSincronizacao
} from "./SincronizarEstoqueService";
import {
  listarProdutosSmartpos,
  motivoDoErroSmartpos,
  paraProdutoExternoSmartpos,
  POR_PAGINA
} from "./smartposApi";
import { buscarIntegracao, PROVIDER_SMARTPOS } from "./StockIntegrationService";

/*
 * Puxa o catálogo da SmartPOS e joga no núcleo de sincronização — o mesmo da
 * planilha, do Minha Loja Conectada e do Nex.
 *
 * Mesmo desenho do Minha Loja Conectada: paginação com teto (uma API que
 * ignorasse `page` devolveria a primeira página para sempre), a falha gravada
 * em `lastError` ANTES de subir, e nada gravado com a paginação pela metade —
 * meia carga faria o que ficou de fora sair do catálogo (origem-snapshot).
 */

const MAX_PAGINAS = 400; // 400 x 100 = 40.000 produtos

interface Request {
  companyId: number;
  userId?: number | null;
  simular?: boolean;
}

export interface ResumoDaSincronizacaoSmartpos extends ResumoDaSincronizacao {
  paginas: number;
  recebidos: number;
}

const SincronizarComSmartposService = async ({
  companyId,
  userId = null,
  simular = false
}: Request): Promise<ResumoDaSincronizacaoSmartpos> => {
  const integracao = await buscarIntegracao(companyId, PROVIDER_SMARTPOS);

  if (!integracao || !integracao.apiKeyId || !integracao.apiKeySecret) {
    throw new AppError(
      "Conecte a SmartPOS antes de sincronizar: falta o Identificador ou o Segredo da chave."
    );
  }

  const secret = decifrar(integracao.apiKeySecret);
  if (!secret) {
    throw new AppError(
      "Não consegui ler o segredo guardado da SmartPOS. Salve a chave de novo na tela."
    );
  }

  const credencial = { keyId: integracao.apiKeyId, secret };
  const itens: ProdutoExterno[] = [];
  let pagina = 1;
  let paginas = 0;

  try {
    for (; pagina <= MAX_PAGINAS; pagina += 1) {
      // eslint-disable-next-line no-await-in-loop
      const resposta = await listarProdutosSmartpos(credencial, pagina);
      paginas += 1;

      if (!resposta.itens.length) break;
      resposta.itens.forEach(bruto => {
        itens.push(paraProdutoExternoSmartpos(bruto));
      });

      if (resposta.total !== null && itens.length >= resposta.total) break;
      if (resposta.total === null && resposta.itens.length < POR_PAGINA) break;
    }
  } catch (err: any) {
    const motivo = motivoDoErroSmartpos(err);
    logger.error(
      `[smartpos] empresa ${companyId}: falha na página ${pagina} — ${motivo}`
    );
    await integracao.update({ lastError: motivo });
    throw new AppError(motivo);
  }

  const resumo = await SincronizarEstoqueService({
    companyId,
    itens,
    origem: "smartpos",
    userId,
    atualizarPrecos: integracao.updatePrices,
    atualizarNomes: Boolean(integracao.updateNames),
    criarNovos: integracao.createMissing,
    simular
  });

  const completo: ResumoDaSincronizacaoSmartpos = {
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

export default SincronizarComSmartposService;
