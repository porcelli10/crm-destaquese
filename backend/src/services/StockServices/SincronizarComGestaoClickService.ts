import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import { chamarGestaoClick } from "../GestaoClickServices/gestaoClickClient";
import { integracaoAtiva } from "../GestaoClickServices/GestaoClickClienteService";
import { paraProdutoExternoGestaoClick } from "./gestaoClickProdutos";
import { ProdutoExterno } from "./produtoExterno";
import SincronizarEstoqueService, {
  ResumoDaSincronizacao
} from "./SincronizarEstoqueService";
import { buscarIntegracao, PROVIDER_GESTAOCLICK } from "./StockIntegrationService";

/*
 * Puxa o catálogo do GestãoClick para o estoque do CRM (2026-11-03, Rei do
 * Celular): a busca de preço do agente (`/api/products/search`) lê o estoque
 * DAQUI, e a loja que guarda tudo no GestãoClick tinha 0 produtos aqui — toda
 * pergunta de preço que não fosse tela/bateria virava transferência.
 *
 * As credenciais são as da integração do GestãoClick que já existe
 * (`GestaoClickIntegrations`, a mesma da O.S.). A linha `provider: gestaoclick`
 * em `StockIntegrations` é o interruptor e as opções (preço, criar, nome) —
 * mesmo contrato das outras origens, para a rodada das 2h e o
 * `planejarSincronizacao` tratarem igual.
 *
 * Mesmo desenho da SmartPOS: paginação com teto, falha gravada em `lastError`
 * ANTES de subir, e nada gravado com a paginação pela metade (meia carga faria
 * o resto sair do catálogo — origem-snapshot).
 */

const POR_PAGINA = 100;
const MAX_PAGINAS = 300; // 30.000 produtos
/** A API do GestãoClick aceita 3 requisições por segundo. */
const PAUSA_MS = 400;

interface Request {
  companyId: number;
  userId?: number | null;
  simular?: boolean;
}

export interface ResumoDaSincronizacaoGestaoClick extends ResumoDaSincronizacao {
  paginas: number;
  recebidos: number;
}

const esperar = (ms: number) => new Promise(r => setTimeout(r, ms));

const SincronizarComGestaoClickService = async ({
  companyId,
  userId = null,
  simular = false
}: Request): Promise<ResumoDaSincronizacaoGestaoClick> => {
  const integracao = await buscarIntegracao(companyId, PROVIDER_GESTAOCLICK);
  if (!integracao) {
    throw new AppError("A sincronização do catálogo com o GestãoClick não está ligada nesta empresa.");
  }

  const gc = await integracaoAtiva(companyId);
  if (!gc) {
    const motivo = "Conecte o GestãoClick (Consulta pelo agente, na tela de O.S.) antes de sincronizar o catálogo.";
    await integracao.update({ lastError: motivo });
    throw new AppError(motivo);
  }

  const itens: ProdutoExterno[] = [];
  let pagina = 1;
  let paginas = 0;

  try {
    for (; pagina <= MAX_PAGINAS; pagina += 1) {
      // eslint-disable-next-line no-await-in-loop
      const r = await chamarGestaoClick(gc, "get", "produtos", {
        params: { limite: POR_PAGINA, pagina }
      });
      paginas += 1;
      const lista: any[] = r?.data || [];
      lista.forEach(bruto =>
        itens.push(
          paraProdutoExternoGestaoClick(bruto, integracao.stockGroups, integracao.stockCodes)
        )
      );

      const total = Number(r?.meta?.total_registros);
      if (!lista.length || !r?.meta?.proxima_pagina) break;
      if (Number.isFinite(total) && itens.length >= total) break;
      // eslint-disable-next-line no-await-in-loop
      await esperar(PAUSA_MS);
    }
    if (pagina > MAX_PAGINAS) {
      throw new Error(`o catálogo passou de ${MAX_PAGINAS} páginas — nada foi gravado`);
    }
  } catch (err: any) {
    const motivo = `GestãoClick, página ${pagina}: ${err?.message || err}`;
    logger.error(`[gestaoclick-catalogo] empresa ${companyId}: ${motivo}`);
    await integracao.update({ lastError: motivo });
    throw new AppError(motivo);
  }

  const resumo = await SincronizarEstoqueService({
    companyId,
    itens,
    origem: "gestaoclick",
    userId,
    atualizarPrecos: integracao.updatePrices,
    atualizarNomes: Boolean(integracao.updateNames),
    criarNovos: integracao.createMissing,
    simular
  });

  const completo: ResumoDaSincronizacaoGestaoClick = { ...resumo, paginas, recebidos: itens.length };

  if (!simular) {
    await integracao.update({
      lastSyncAt: new Date(),
      lastError: null,
      lastResult: JSON.stringify(completo)
    });
  }

  return completo;
};

export default SincronizarComGestaoClickService;
