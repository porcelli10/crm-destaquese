import { ProdutoExterno, paraNumero } from "./produtoExterno";

/*
 * O produto do GestãoClick (`GET /produtos`) no formato do núcleo de
 * sincronização. Regras puras, testáveis sem rede.
 *
 * ## Por que a QUANTIDADE não vem (2026-11-03, Rei do Celular)
 *
 * O catálogo entra para a Bia achar o PREÇO de qualquer peça (conector, sub
 * placa, dock...), não só tela e bateria. O saldo de lá não é o da prateleira:
 * a loja trabalha por encomenda e o campo `estoque` vem 0 ou negativo na maioria
 * (medido: "conector" -6, "Conector G35" -1). E a busca do agente decide
 * "a loja controla estoque" se UM produto tiver saldo positivo — a partir daí
 * todo zerado vira "em falta" e o agente avisa "sem estoque" (ver
 * `controlaEstoque` no `SearchProductsForAgentService`). Com `quantidade: null`
 * o núcleo não toca no saldo, ele fica 0 em tudo e a disponibilidade sai como
 * DESCONHECIDA — o certo para quem compra a peça depois do orçamento.
 */

const texto = (v: unknown): string | null => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s || null;
};

export const paraProdutoExternoGestaoClick = (bruto: any): ProdutoExterno => {
  const venda = paraNumero(bruto?.valor_venda);
  const custo = paraNumero(bruto?.valor_custo);
  return {
    // O `id` do GestãoClick: estável e único. O `codigo_interno` é editável e
    // vem repetido/vazio em cadastro feito à mão.
    codigo: texto(bruto?.id) || "",
    nome: texto(bruto?.nome) || "",
    quantidade: null,
    precoVenda: venda !== null && venda > 0 ? venda : null,
    precoCusto: custo !== null && custo > 0 ? custo : null,
    categoria: texto(bruto?.nome_grupo),
    marca: null,
    unidade: null,
    codigoBarras: texto(bruto?.codigo_barra),
    estoqueMinimo: null,
    ativo: String(bruto?.ativo ?? "1") !== "0"
  };
};
