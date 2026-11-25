/**
 * Comissão do TÉCNICO sobre a O.S. concluída (2026-11-25) — regras puras.
 *
 * Pedido de cliente: % por técnico, calculado sozinho quando a O.S. termina,
 * sobre a mão de obra ou sobre o total, e um fechamento semanal com o total a
 * pagar a cada um.
 *
 * É uma comissão diferente da do VENDEDOR (`helpers/comissaoDaVenda`, sobre a
 * venda do card): quem conserta não é quem vende, e os dois podem ganhar
 * sobre a mesma O.S. Por isso colunas próprias, nos dois lados.
 *
 * ## O que congela
 *
 * O PERCENTUAL e a BASE escolhidos ficam gravados na O.S. no instante em que
 * ela é concluída — mudar o % do técnico amanhã não reescreve a semana já
 * trabalhada (a régua da comissão da venda). O VALOR acompanha o total da
 * O.S. enquanto a comissão não for paga: corrigir um item digitado errado
 * corrige a comissão. Paga, nada muda mais.
 */

import { descontoDoServico } from "./dpsNacional";
import { percentualValido } from "./comissaoDaVenda";

export const CHAVE_DO_PERCENTUAL_DO_TECNICO = "technicianCommissionRate";
export const CHAVE_DA_BASE_DO_TECNICO = "technicianCommissionBase";

export const BASES = ["servico", "total"] as const;
export type BaseDaComissao = typeof BASES[number];

/** Base gravada ou digitada; o que não for uma das duas vira nulo. */
export const baseValida = (bruto: unknown): BaseDaComissao | null => {
  const b = String(bruto ?? "").trim().toLowerCase();
  return (BASES as readonly string[]).includes(b) ? (b as BaseDaComissao) : null;
};

export interface RegraDaComissao {
  rate: number;
  base: BaseDaComissao;
}

/**
 * O % e a base que valem para o técnico. O dele vence o da empresa; `0` do
 * técnico É um percentual ("este não ganha"). A base cai na do técnico, depois
 * na da empresa e por fim na mão de obra — o padrão do pedido.
 *
 * Sem % em lugar nenhum devolve nulo: nada é inventado.
 */
export const regraDoTecnico = (
  tecnico: { technicianCommissionRate?: unknown; technicianCommissionBase?: unknown } | null,
  empresa: { rate?: unknown; base?: unknown }
): RegraDaComissao | null => {
  const proprio = percentualValido(tecnico?.technicianCommissionRate);
  const rate = proprio !== null ? proprio : percentualValido(empresa.rate);
  if (rate === null) return null;
  const base =
    baseValida(tecnico?.technicianCommissionBase) || baseValida(empresa.base) || "servico";
  return { rate, base };
};

const dinheiro = (v: number): number => Math.round(v * 100) / 100;

/**
 * O valor sobre o qual a comissão incide. "servico" = os itens de mão de obra
 * menos a parte do desconto que cabe a eles (a mesma régua da NFS-e); "total"
 * = o total da O.S.
 */
export const valorDaBase = (
  os: {
    totalValue?: unknown;
    discount?: unknown;
    items?: Array<{ type?: string; quantity?: unknown; unitPrice?: unknown }>;
  },
  base: BaseDaComissao
): number => {
  if (base === "total") return Math.max(0, dinheiro(Number(os.totalValue) || 0));
  let servicos = 0;
  let pecas = 0;
  (os.items || []).forEach(item => {
    const v = (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0);
    if ((item.type || "servico") === "peca") pecas += v;
    else servicos += v;
  });
  const desconto = descontoDoServico(Number(os.discount) || 0, servicos, pecas);
  return Math.max(0, dinheiro(servicos - desconto));
};

export const valorDaComissao = (base: number, rate: number): number =>
  dinheiro((base * rate) / 100);

const dataUtc = (dia: string): Date => new Date(`${dia}T12:00:00Z`);
const paraDia = (d: Date): string => d.toISOString().slice(0, 10);

/** A semana (segunda a domingo) que contém o dia civil informado. */
export const semanaDe = (dia: string): { de: string; ate: string } => {
  const d = dataUtc(dia);
  const desdeSegunda = (d.getUTCDay() + 6) % 7;
  const segunda = new Date(d.getTime() - desdeSegunda * 86400000);
  const domingo = new Date(segunda.getTime() + 6 * 86400000);
  return { de: paraDia(segunda), ate: paraDia(domingo) };
};
