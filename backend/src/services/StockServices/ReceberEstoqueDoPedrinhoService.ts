import AppError from "../../errors/AppError";
import StockIntegration from "../../models/StockIntegration";
import { logger } from "../../utils/logger";
import { normalizarProdutoExterno, ProdutoExterno } from "./produtoExterno";
import SincronizarEstoqueService, {
  ResumoDaSincronizacao
} from "./SincronizarEstoqueService";

/*
 * A terceira origem do estoque: o PEDRINHO **empurra** o catálogo do Nextar.
 *
 * ## Por que empurrar, e não puxar como o Minha Loja Conectada
 *
 * O Nextar é um PDV que roda na máquina da loja, atrás do roteador dela. Não
 * há endereço para o CRM chamar, e não haveria mesmo que houvesse: quem sabe
 * QUANDO o catálogo mudou é quem está lá. Puxar exigiria abrir a máquina da
 * loja para a internet — trocar um problema de integração por um de segurança.
 *
 * Invertida a direção, o polling desaparece junto: não existe janela em que o
 * saldo daqui esteja atrasado por decisão de arquitetura, como acontece no
 * Minha Loja Conectada. O atraso passa a ser o intervalo com que o PEDRINHO
 * roda, que é escolha de quem opera.
 *
 * ## O corpo vem CRU, de propósito
 *
 * Quem envia manda as linhas do jeito que o Nextar exportou — "Código",
 * "Preço de custo", "Estoque" — e é o `normalizarProdutoExterno` que traduz,
 * o MESMO que a planilha e o ERP usam. Exigir um formato nosso obrigaria o
 * outro lado a mapear coluna por coluna, e cada mapeamento seria um lugar novo
 * para o saldo entrar na chave errada em silêncio.
 *
 * ## O que este serviço NÃO decide
 *
 * Criar produto, sobrescrever preço, tratar ausência de quantidade e contar o
 * que não veio são todos do `SincronizarEstoqueService`, e continuam sendo.
 * Este arquivo é a porta: valida o envio, traduz e registra o resultado.
 */

/*
 * Mesmo teto da planilha, pelo mesmo motivo: um envio maior que isto quase
 * sempre é a automação repetindo o catálogo, não uma loja com 20 mil peças. E
 * o corpo do Express para em 10 MB antes disto (ver `app.ts`), então um envio
 * gigante viraria "413" sem explicação — melhor recusar com uma frase.
 */
const LIMITE_DE_ITENS = 20000;

interface Request {
  integracao: StockIntegration;
  /** As linhas como o sistema de origem as exportou. */
  brutos: any[];
  /** Sobrepõem a configuração salva, quando o envio manda o campo. */
  atualizarPrecos?: boolean;
  criarNovos?: boolean;
  simular?: boolean;
}

export interface ResumoDoEnvio extends ResumoDaSincronizacao {
  /** Quantos vieram no corpo, antes de qualquer tradução nossa. */
  recebidos: number;
}

const ReceberEstoqueDoPedrinhoService = async ({
  integracao,
  brutos,
  atualizarPrecos,
  criarNovos,
  simular = false
}: Request): Promise<ResumoDoEnvio> => {
  const { companyId } = integracao;

  if (!Array.isArray(brutos)) {
    throw new AppError(
      'Mande a lista de produtos em "produtos" (um array de objetos).'
    );
  }

  /*
   * Lista vazia é RECUSADA, e não tratada como "rodada sem novidade".
   *
   * Ela não faria estrago — nada é desativado por não ter vindo —, mas gravaria
   * `lastSyncAt` como se tivesse dado certo, e a tela passaria a dizer
   * "sincronizado agora há pouco" para uma automação quebrada. O sintoma some
   * justamente no lugar onde alguém iria procurá-lo.
   */
  if (!brutos.length) {
    throw new AppError(
      "O envio veio sem nenhum produto. Nada foi alterado no estoque."
    );
  }

  if (brutos.length > LIMITE_DE_ITENS) {
    throw new AppError(
      `O envio tem ${brutos.length} produtos, acima do limite de ${LIMITE_DE_ITENS}. Divida em lotes.`
    );
  }

  const itens: ProdutoExterno[] = brutos.map(normalizarProdutoExterno);

  /*
   * Nenhum item com código é a assinatura de um mapeamento errado do outro
   * lado — a coluna de código veio com um nome que não reconhecemos. Sem esta
   * checagem a rodada terminaria "com sucesso", `semCodigo` igual ao total e
   * zero efeito, e quem operasse veria uma integração verde que não faz nada.
   */
  if (!itens.some(item => item.codigo)) {
    throw new AppError(
      "Nenhum produto do envio tem código. Confira o nome da coluna: reconheço código, ref, sku, referencia, codigo_produto."
    );
  }

  const resumo = await SincronizarEstoqueService({
    companyId,
    itens,
    origem: "pedrinho",
    userId: null,
    /*
     * O envio pode sobrepor a configuração da tela, mas só quando manda o
     * campo. `undefined` cai no que está salvo — assim quem operou a chave no
     * CRM não a perde porque o script não conhecia o parâmetro.
     */
    atualizarPrecos:
      atualizarPrecos === undefined ? integracao.updatePrices : atualizarPrecos,
    criarNovos: criarNovos === undefined ? integracao.createMissing : criarNovos,
    simular
  });

  const completo: ResumoDoEnvio = { ...resumo, recebidos: brutos.length };

  if (!simular) {
    await integracao.update({
      lastSyncAt: new Date(),
      lastError: null,
      lastResult: JSON.stringify(completo)
    });
  }

  logger.info(
    `[pedrinho] empresa ${companyId}: ${completo.recebidos} recebidos, ` +
      `${completo.criados} criados, ${completo.saldoAjustado} saldos ajustados, ` +
      `${completo.semQuantidade} sem quantidade${simular ? " (simulação)" : ""}`
  );

  return completo;
};

export default ReceberEstoqueDoPedrinhoService;
