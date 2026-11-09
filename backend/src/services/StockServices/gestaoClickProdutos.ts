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
 *
 * ## Exceção: grupos com saldo real (2026-11-09, Rei do Celular)
 *
 * O acessório de prateleira (fone, película, carregador) TEM saldo certo lá:
 * zerado é "acabou". Os grupos listados em `StockIntegrations.stockGroups`
 * trazem o `estoque` e marcam `controlaEstoque: true`; com a opção ligada, os
 * demais marcam `false`, para a busca do agente não tratar a peça por
 * encomenda como "em falta" só porque a empresa passou a ter saldo positivo
 * em algum produto. Sem `stockGroups`, nada muda: `quantidade: null` e
 * `controlaEstoque` ausente.
 *
 * `StockIntegrations.stockCodes` (mesmo dia) faz o mesmo por `codigo_interno`:
 * 37 dos acessórios da loja estavam sem grupo. Grupo OU código.
 */

/** Código interno: sem espaço sobrando e sem caixa ("kd-22c" = "KD-22C"). */
const chaveDoCodigo = (v: unknown): string => String(v ?? "").trim().toUpperCase();

/** Comparação de nome de grupo: sem caixa, sem acento, sem espaço sobrando. */
export const chaveDoGrupo = (v: unknown): string =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const texto = (v: unknown): string | null => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s || null;
};

export const paraProdutoExternoGestaoClick = (
  bruto: any,
  gruposComEstoque: string[] | null = null,
  codigosComEstoque: string[] | null = null
): ProdutoExterno => {
  const venda = paraNumero(bruto?.valor_venda);
  const custo = paraNumero(bruto?.valor_custo);
  const grupos = (gruposComEstoque || []).map(chaveDoGrupo).filter(Boolean);
  const codigos = (codigosComEstoque || []).map(chaveDoCodigo).filter(Boolean);
  const ligado = grupos.length > 0 || codigos.length > 0;
  const codigoInterno = chaveDoCodigo(bruto?.codigo_interno);
  const comSaldo =
    grupos.includes(chaveDoGrupo(bruto?.nome_grupo)) ||
    (codigoInterno !== "" && codigos.includes(codigoInterno));
  const saldo = comSaldo ? paraNumero(bruto?.estoque) : null;
  return {
    ...(ligado ? { controlaEstoque: comSaldo } : {}),
    // O `id` do GestãoClick: estável e único. O `codigo_interno` é editável e
    // vem repetido/vazio em cadastro feito à mão.
    codigo: texto(bruto?.id) || "",
    nome: texto(bruto?.nome) || "",
    // Grupo com saldo real e `estoque` ilegível: `null` (não toca no saldo),
    // nunca zero — zero seria afirmar "acabou" sem a origem ter dito.
    quantidade: saldo,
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
