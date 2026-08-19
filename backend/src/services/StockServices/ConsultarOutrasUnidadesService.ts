import Product from "../../models/Product";
import { logger } from "../../utils/logger";
import {
  consultarProdutoPorRef,
  motivoDoErro
} from "./minhaLojaConectadaApi";
import MoveStockService from "./MoveStockService";
import { SaldoDeOutraUnidade, saldoPorUnidade } from "./produtoExterno";
import { buscarIntegracao } from "./StockIntegrationService";

/*
 * "Tem em outra unidade?" — perguntado na hora, para UMA peça.
 *
 * ## Por que sob demanda, e não numa sincronização
 *
 * O saldo das outras unidades só existe no endpoint de DETALHE do Minha Loja
 * Conectada, que atende **um produto por chamada**, com teto de **60 chamadas
 * por minuto** (medido: `x-ratelimit-limit: 60`). Varrer os 5.059 produtos da
 * Tupã levaria ~85 minutos e consumiria a cota inteira — a mesma que a
 * sincronização do saldo local usa.
 *
 * E não precisa: o cliente pergunta de UMA peça. Uma chamada no momento da
 * pergunta responde com dado fresco e sobra cota. O resultado é gravado nas
 * colunas do produto para a tela poder mostrar, com a data ao lado.
 *
 * ## O saldo local também é conferido aqui, e passa pelo caminho de sempre
 *
 * A mesma resposta traz o saldo local (`disponivel`), mais novo que o da
 * última sincronização. Aplicá-lo é de graça — e é aplicado por
 * `MoveStockService` tipo "ajuste", nunca por escrita direta: é a regra do
 * projeto, e é o que deixa o razão explicando de onde veio cada número.
 * Ajuste sem diferença não cria linha, então perguntar dez vezes pela mesma
 * peça não polui o extrato.
 */

/**
 * Quanto tempo um saldo consultado continua servindo.
 *
 * Dois minutos porque o mesmo atendimento pergunta a mesma coisa mais de uma
 * vez ("e a capa?", "e aquela tela?"), e porque é o que impede uma conversa
 * agitada de gastar a cota de 60/min sozinha. Estoque de distribuidora não
 * muda a cada dois minutos; a cota, sim.
 */
export const VALIDADE_EM_SEGUNDOS = 120;

export interface ResultadoDasOutrasUnidades {
  /** Se houve chamada à API agora. `false` com dado = veio do cache. */
  consultado: boolean;
  local: number | null;
  outras: number | null;
  detalhe: SaldoDeOutraUnidade[];
  /** Quando este número foi obtido da API. */
  em: Date | null;
  motivo?:
    | "sem_integracao"
    | "sem_codigo"
    | "cache"
    | "nao_encontrado"
    | "falhou";
}

const numero = (valor: any): number => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

const doBanco = (
  produto: Product,
  motivo: ResultadoDasOutrasUnidades["motivo"]
): ResultadoDasOutrasUnidades => ({
  consultado: false,
  local: produto.stock === null ? null : numero(produto.stock),
  outras:
    produto.stockOtherUnits === null || produto.stockOtherUnits === undefined
      ? null
      : numero(produto.stockOtherUnits),
  // O detalhe por unidade NÃO é guardado: ele é o mesmo número já gravado em
  // `stockOtherUnits`, repartido. Guardar os dois seria manter o mesmo dado em
  // dois lugares, e um deles envelheceria diferente do outro.
  detalhe: [],
  em: produto.stockOtherUnitsAt || null,
  motivo
});

interface Request {
  companyId: number;
  product: Product;
  userId?: number | null;
  /** Ignora o cache e pergunta de novo (o botão da tela usa isto). */
  forcar?: boolean;
}

const ConsultarOutrasUnidadesService = async ({
  companyId,
  product,
  userId = null,
  forcar = false
}: Request): Promise<ResultadoDasOutrasUnidades> => {
  const integracao = await buscarIntegracao(companyId);

  if (!integracao || !integracao.active || !integracao.baseUrl || !integracao.token) {
    return doBanco(product, "sem_integracao");
  }

  /*
   * Sem código não há como perguntar: o detalhe é consultado por `ref`. É o
   * mesmo motivo pelo qual a sincronização pula item sem código.
   */
  if (!product.sku) {
    return doBanco(product, "sem_codigo");
  }

  if (!forcar && product.stockOtherUnitsAt) {
    const idade = (Date.now() - new Date(product.stockOtherUnitsAt).getTime()) / 1000;
    if (idade < VALIDADE_EM_SEGUNDOS) {
      return doBanco(product, "cache");
    }
  }

  let bruto: any;
  try {
    bruto = await consultarProdutoPorRef({
      baseUrl: integracao.baseUrl,
      token: integracao.token,
      ref: product.sku
    });
  } catch (err: any) {
    /*
     * Falhar aqui NÃO pode derrubar a resposta ao cliente. A pergunta que o
     * agente está respondendo é "vocês têm?", e o saldo local já responde
     * isso; a outra unidade é um extra. Um 429 (cota estourada) viraria
     * silêncio no WhatsApp se isto subisse como erro.
     */
    logger.warn(
      `[MLC] outras unidades de ${product.sku} (empresa ${companyId}): ${motivoDoErro(err)}`
    );
    return doBanco(product, "falhou");
  }

  if (!bruto) {
    return doBanco(product, "nao_encontrado");
  }

  const saldo = saldoPorUnidade(bruto);
  const agora = new Date();

  await product.update({
    stockOtherUnits: saldo.outras,
    stockOtherUnitsAt: agora
  });

  /*
   * O saldo local vem de carona e é aplicado pelo caminho de sempre. Best
   * effort: falhar em ajustar o saldo não pode apagar a resposta sobre as
   * outras unidades, que é o que foi perguntado.
   */
  if (saldo.local !== null && product.type !== "servico") {
    try {
      await MoveStockService({
        companyId,
        productId: product.id,
        type: "ajuste",
        quantity: saldo.local,
        reason: "Conferido no Minha Loja Conectada",
        userId,
        // A origem controla saldo negativo (peça vendida sem entrada), e aqui
        // o CRM é espelho de leitura dela — mesma razão da sincronização. Sem
        // isto, consultar uma peça negativa lá só produziria um WARN no log e
        // o saldo daqui ficaria parado no valor antigo.
        permitirNegativo: true
      });
    } catch (err: any) {
      logger.warn(
        `[MLC] nao ajustei o saldo local de ${product.sku}: ${err?.message}`
      );
    }
  }

  return {
    consultado: true,
    local: saldo.local,
    outras: saldo.outras,
    detalhe: saldo.detalhe,
    em: agora
  };
};

export default ConsultarOutrasUnidadesService;
