import { chamarGestaoClick } from "./gestaoClickClient";
import { integracaoAtiva } from "./GestaoClickClienteService";
import { precosDoModelo, termoDaBusca } from "../../helpers/gestaoClick";
import { logger } from "../../utils/logger";

export type ResultadoDoPreco =
  | { ok: true; itens: { id: string; nome: string; valor: number }[] }
  | { ok: false; motivo: string; mensagem: string };

/**
 * O preço de TELA e BATERIA pelo cadastro de produtos do GestãoClick
 * (2026-10-23, Rei do Celular: "a Bia passar valor da tela frontal e bateria,
 * os serviços mais comuns, pro cliente já dar o ok pelo WhatsApp").
 *
 * A loja cadastra uma peça por modelo ("Frontal Samsung M12", "bateria a35")
 * com o valor de venda — é esse o preço. Só com `osRegras.precos` ligado.
 * Devolve até 4 itens (o mesmo modelo pode ter incell e OLED); o `id` volta
 * para a O.S. quando o cliente aprova.
 */
const PrecoDoReparoGestaoClickService = async ({
  companyId,
  modelo,
  peca
}: {
  companyId: number;
  modelo?: string;
  peca?: string;
}): Promise<ResultadoDoPreco> => {
  const integracao = await integracaoAtiva(companyId);
  if (!integracao?.osRegras?.precos) {
    return { ok: false, motivo: "desligado", mensagem: "A consulta de preço não está ligada nesta loja." };
  }
  const p = peca === "bateria" ? "bateria" : peca === "tela" ? "tela" : null;
  if (!p) return { ok: false, motivo: "peca", mensagem: "Só consulto preço de tela ou bateria." };
  const termo = termoDaBusca(modelo);
  if (!termo) return { ok: false, motivo: "sem_modelo", mensagem: "Preciso do modelo do aparelho." };

  try {
    // "11" devolve 103 produtos: a peça pode estar na 2ª página. Até 3 (o teto da API
    // é 3 requisições por segundo, e o cliente está esperando no WhatsApp).
    const produtos: any[] = [];
    for (let pagina = 1; pagina <= 3; pagina += 1) {
      // eslint-disable-next-line no-await-in-loop
      const r = await chamarGestaoClick(integracao, "get", "produtos", {
        params: { nome: termo, ativo: 1, limite: 100, pagina }
      });
      produtos.push(...(r?.data || []));
      if (!r?.meta?.proxima_pagina) break;
    }
    const itens = precosDoModelo(produtos, modelo, p).slice(0, 4);
    if (!itens.length) {
      return { ok: false, motivo: "nao_encontrado", mensagem: "Não achei esse modelo na tabela da loja." };
    }
    return { ok: true, itens };
  } catch (err: any) {
    logger.warn(`[gestaoclick] empresa ${companyId}: consulta de preço falhou: ${err?.message}`);
    return { ok: false, motivo: "falhou", mensagem: "Não consegui consultar a tabela agora." };
  }
};

export default PrecoDoReparoGestaoClickService;
