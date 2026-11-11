import AppError from "../../errors/AppError";
import { decifrar } from "../../helpers/segredoDeIntegracao";
import { logger } from "../../utils/logger";
import SincronizarEstoqueService, {
  ResumoDaSincronizacao
} from "./SincronizarEstoqueService";
import { buscarIntegracao, PROVIDER_VIRABC } from "./StockIntegrationService";
import {
  buscarPrazos,
  buscarPrecos,
  indexarPrazos,
  motivoDoErroVirabc,
  paraProdutoExternoVirabc
} from "./virabcApi";

/*
 * Puxa a tabela de preços (e a de prazos) da VIRABC para o estoque do CRM
 * (2026-11-11, empresa 91). Ver `virabcApi.ts` para o formato e as regras.
 *
 * - O token da tabela de PREÇOS está em `StockIntegrations.token`, o da de
 *   PRAZOS em `apiKeySecret`; os dois cifrados.
 * - Prazos que falham NÃO derrubam a rodada: os preços entram, sem prazo, e o
 *   motivo vai para `lastError`. Preço é o essencial; prazo é complemento — e
 *   gravar sem prazo limpa o prazo velho, o que é o certo quando não se sabe.
 *   Exceção: se a tabela de prazos falhar, os prazos JÁ gravados não são
 *   tocados (`prazo: undefined`), para uma instabilidade de lá não apagar os
 *   1.067 prazos daqui.
 * - Preços que falham não gravam nada: meia carga faria o resto sair do
 *   catálogo (origem-snapshot).
 */

export interface ResumoDaSincronizacaoVirabc extends ResumoDaSincronizacao {
  recebidos: number;
  comPrazo: number;
  prazosRecebidos: number;
  avisoDosPrazos: string | null;
}

const SincronizarComVirabcService = async ({
  companyId,
  userId = null,
  simular = false
}: {
  companyId: number;
  userId?: number | null;
  simular?: boolean;
}): Promise<ResumoDaSincronizacaoVirabc> => {
  const integracao = await buscarIntegracao(companyId, PROVIDER_VIRABC);
  if (!integracao || !integracao.token) {
    throw new AppError("Conecte a VIRABC (token da tabela de preços) antes de sincronizar.");
  }

  const credencial = {
    baseUrl: integracao.baseUrl || null,
    tokenPrecos: decifrar(integracao.token),
    tokenPrazos: integracao.apiKeySecret ? decifrar(integracao.apiKeySecret) : null
  };

  let precos;
  try {
    precos = await buscarPrecos(credencial);
  } catch (err: any) {
    const motivo = motivoDoErroVirabc(err, "preços");
    logger.error(`[virabc] empresa ${companyId}: ${motivo}`);
    await integracao.update({ lastError: motivo });
    throw new AppError(motivo);
  }

  let prazos: any[] | null = [];
  let avisoDosPrazos: string | null = null;
  if (credencial.tokenPrazos) {
    try {
      prazos = await buscarPrazos(credencial);
    } catch (err: any) {
      prazos = null;
      avisoDosPrazos = `${motivoDoErroVirabc(err, "prazos")} Os preços foram atualizados; os prazos ficaram como estavam.`;
      logger.warn(`[virabc] empresa ${companyId}: ${avisoDosPrazos}`);
    }
  }

  const indice = indexarPrazos(prazos || []);
  const itens = precos.map(p => {
    const item = paraProdutoExternoVirabc(p, indice);
    // Tabela de prazos fora do ar: não mexe nos prazos já gravados.
    if (prazos === null) delete item.prazo;
    return item;
  });

  const resumo = await SincronizarEstoqueService({
    companyId,
    itens,
    origem: "virabc",
    userId,
    atualizarPrecos: integracao.updatePrices,
    atualizarNomes: Boolean(integracao.updateNames),
    criarNovos: integracao.createMissing,
    simular
  });

  const completo: ResumoDaSincronizacaoVirabc = {
    ...resumo,
    recebidos: itens.length,
    comPrazo: itens.filter(i => i.prazo).length,
    prazosRecebidos: (prazos || []).length,
    avisoDosPrazos
  };

  if (!simular) {
    await integracao.update({
      lastSyncAt: new Date(),
      lastError: avisoDosPrazos,
      lastResult: JSON.stringify(completo)
    });
  }

  return completo;
};

export default SincronizarComVirabcService;
