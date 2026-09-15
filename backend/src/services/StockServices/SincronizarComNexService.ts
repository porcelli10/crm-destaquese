import AppError from "../../errors/AppError";
import { decifrar } from "../../helpers/segredoDeIntegracao";
import { logger } from "../../utils/logger";
import coletarDoNex from "./coletarDoNex";
import SincronizarEstoqueService, {
  ResumoDaSincronizacao
} from "./SincronizarEstoqueService";
import { buscarIntegracao, PROVIDER_NEX } from "./StockIntegrationService";

/*
 * Puxa o catálogo do Nex e joga no núcleo de sincronização — o mesmo que a
 * planilha e o Minha Loja Conectada usam.
 *
 * ## Onde o navegador roda
 *
 * Diferente das outras origens, esta abre um Chromium DENTRO do servidor do
 * CRM (ver `coletarDoNex`). É o preço de o cliente não instalar nada: o login
 * no Nex só entrega o estoque a uma sessão de navegador completa, então o
 * navegador tem de existir em algum lugar — e o lugar que dispensa instalação
 * na loja é aqui.
 *
 * ## A falha é gravada ANTES de subir
 *
 * Como no Minha Loja Conectada: sem isso a tela mostraria só o toast de erro,
 * que some, e quem abrisse depois veria uma integração aparentemente saudável
 * com o saldo parado. E nada é gravado com coleta incompleta — meia coleta
 * faria o catálogo que ficou de fora aparecer em `naoVieram`.
 */

interface Request {
  companyId: number;
  userId?: number | null;
  simular?: boolean;
}

export interface ResumoDaSincronizacaoNex extends ResumoDaSincronizacao {
  paginas: number;
  recebidos: number;
}

const SincronizarComNexService = async ({
  companyId,
  userId = null,
  simular = false
}: Request): Promise<ResumoDaSincronizacaoNex> => {
  const integracao = await buscarIntegracao(companyId, PROVIDER_NEX);

  if (!integracao || !integracao.nexEmail || !integracao.nexPassword) {
    throw new AppError(
      "Conecte o Nex antes de sincronizar: falta o e-mail ou a senha."
    );
  }

  const senha = decifrar(integracao.nexPassword);
  if (!senha) {
    // A senha não decifrou (chave trocada, valor corrompido). Reconectar
    // regrava com a chave atual — é acionável, ao contrário de "erro interno".
    throw new AppError(
      "Não consegui ler a senha guardada do Nex. Reconecte o Nex na tela."
    );
  }

  let coleta;
  try {
    coleta = await coletarDoNex({
      email: integracao.nexEmail,
      senha,
      shopcode: null
    });
  } catch (err: any) {
    const motivo = err?.message || String(err);
    logger.error(`[nex] empresa ${companyId}: falha na coleta — ${motivo}`);
    await integracao.update({ lastError: motivo });
    throw new AppError(motivo);
  }

  const resumo = await SincronizarEstoqueService({
    companyId,
    itens: coleta.itens,
    origem: "nex",
    userId,
    atualizarPrecos: integracao.updatePrices,
    atualizarNomes: Boolean(integracao.updateNames),
    criarNovos: integracao.createMissing,
    simular
  });

  const completo: ResumoDaSincronizacaoNex = {
    ...resumo,
    paginas: coleta.paginas,
    recebidos: coleta.recebidos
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

export default SincronizarComNexService;
