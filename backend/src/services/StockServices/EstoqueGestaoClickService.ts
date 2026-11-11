import { Op, fn, col } from "sequelize";
import AppError from "../../errors/AppError";
import GestaoClickIntegration from "../../models/GestaoClickIntegration";
import Product from "../../models/Product";
import Setting from "../../models/Setting";
import StockIntegration from "../../models/StockIntegration";
import { logger } from "../../utils/logger";
import * as GestaoClickIntegrationService from "../GestaoClickServices/GestaoClickIntegrationService";
import { BASE_PADRAO } from "../GestaoClickServices/gestaoClickClient";
import {
  CHAVE_DA_FONTE,
  fonteDaConsultaDeOs
} from "../ServiceOrderServices/fonteDaConsultaDeOs";
import { buscarIntegracao, PROVIDER_GESTAOCLICK } from "./StockIntegrationService";

/*
 * A aba GestãoClick de Estoque › Alimentar estoque (2026-11-11).
 *
 * Até aqui o catálogo do GestãoClick só existia na Rei do Celular, ligado por
 * banco: as credenciais moravam na tela de O.S. (atrás da escolha "onde o
 * agente procura a O.S.") e a sincronização, os grupos e os códigos com saldo
 * não tinham tela nenhuma.
 *
 * ## As credenciais são UMA só
 *
 * Os tokens continuam em `GestaoClickIntegrations` — a mesma linha que a O.S.,
 * o cadastro de lead e o aviso de situação usam. Duas cópias divergiriam no dia
 * em que a loja trocasse o token num lugar só. A linha `provider: gestaoclick`
 * de `StockIntegrations` é só o interruptor e as opções do catálogo.
 *
 * ## Conectar pelo Estoque NÃO pode mudar onde o agente procura a O.S.
 *
 * `fontePadrao` vira "gestaoclick" assim que existe integração ativa. Uma loja
 * que guarda as O.S. no CRM e só quer o catálogo passaria a ter o agente
 * consultando O.S. no GestãoClick sem ninguém pedir. Por isso, quando os tokens
 * entram por aqui e a empresa não tinha escolha gravada, a fonte que VALIA
 * antes é gravada como escolha. Quem quiser o GestãoClick para as O.S. troca na
 * tela de O.S., como sempre.
 */

/** Teto de grupos/códigos: é uma lista digitada, não uma importação. */
const MAX_ITENS = 500;

/**
 * Lista digitada (vírgula, ponto e vírgula ou quebra de linha) ou array →
 * lista limpa, sem repetidos (sem caixa), com teto. Vazia = `null`, que é o
 * "desligado" que o tradutor de produto entende.
 */
export const listaDeTexto = (valor: unknown): string[] | null => {
  const brutos = Array.isArray(valor)
    ? valor
    : String(valor ?? "").split(/[\n;,]+/);
  const vistos = new Set<string>();
  const lista: string[] = [];
  for (const b of brutos) {
    const t = String(b ?? "").replace(/\s+/g, " ").trim();
    if (!t) continue;
    const chave = t.toLowerCase();
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    lista.push(t);
    if (lista.length >= MAX_ITENS) break;
  }
  return lista.length ? lista : null;
};

const ultimoResumo = (r: StockIntegration | null): any | null => {
  if (!r?.lastResult) return null;
  try {
    return JSON.parse(r.lastResult);
  } catch (e) {
    return null;
  }
};

export interface EstoqueGestaoClickParaTela {
  credencial: {
    conectada: boolean;
    baseUrl: string;
    accessToken: string;
    hasSecret: boolean;
    active: boolean;
  };
  basePadrao: string;
  sincronizacao: {
    ligada: boolean;
    active: boolean;
    updatePrices: boolean;
    updateNames: boolean;
    createMissing: boolean;
    stockGroups: string[];
    stockCodes: string[];
    lastSyncAt: Date | null;
    lastError: string | null;
    lastResult: any | null;
  };
  /** Grupos (categorias) que já vieram do GestãoClick, para sugerir na tela. */
  gruposConhecidos: string[];
  /** Onde o agente procura a O.S. hoje — a tela avisa que não muda por aqui. */
  fonteDaOs: string;
}

export const mostrarEstoqueGestaoClick = async (
  companyId: number
): Promise<EstoqueGestaoClickParaTela> => {
  const [gc, sync, fonte, grupos] = await Promise.all([
    GestaoClickIntegration.findOne({ where: { companyId } }),
    buscarIntegracao(companyId, PROVIDER_GESTAOCLICK),
    fonteDaConsultaDeOs(companyId),
    Product.findAll({
      // A categoria do produto sincronizado É o `nome_grupo` do GestãoClick.
      // Não há coluna que diga de qual origem o produto veio (`origin` é a
      // origem FISCAL), então sugere as categorias do catálogo da empresa.
      where: {
        companyId,
        category: { [Op.ne]: null }
      },
      attributes: [[fn("DISTINCT", col("category")), "category"]],
      raw: true
    }).catch(() => [] as any[])
  ]);

  return {
    credencial: {
      conectada: Boolean(gc),
      baseUrl: gc?.baseUrl || BASE_PADRAO,
      accessToken: gc?.accessToken || "",
      hasSecret: Boolean(gc?.secretToken),
      active: Boolean(gc?.active)
    },
    basePadrao: BASE_PADRAO,
    sincronizacao: {
      ligada: Boolean(sync),
      active: Boolean(sync?.active),
      // O GestãoClick traz preço de venda e custo: nasce ligado, como a SmartPOS.
      updatePrices: sync ? sync.updatePrices : true,
      updateNames: sync ? Boolean(sync.updateNames) : true,
      createMissing: sync ? sync.createMissing : true,
      stockGroups: sync?.stockGroups || [],
      stockCodes: sync?.stockCodes || [],
      lastSyncAt: sync?.lastSyncAt || null,
      lastError: sync?.lastError || null,
      lastResult: ultimoResumo(sync)
    },
    gruposConhecidos: (grupos as any[])
      .map(g => String(g.category || "").trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, "pt-BR")),
    fonteDaOs: fonte.fonte
  };
};

interface SalvarRequest {
  companyId: number;
  baseUrl?: string;
  accessToken?: string;
  secretToken?: string;
  active?: boolean;
  updatePrices?: boolean;
  updateNames?: boolean;
  createMissing?: boolean;
  stockGroups?: unknown;
  stockCodes?: unknown;
}

export const salvarEstoqueGestaoClick = async ({
  companyId,
  baseUrl,
  accessToken,
  secretToken,
  active,
  updatePrices,
  updateNames,
  createMissing,
  stockGroups,
  stockCodes
}: SalvarRequest): Promise<EstoqueGestaoClickParaTela> => {
  const existente = await GestaoClickIntegration.findOne({ where: { companyId } });

  const mexeuNaCredencial =
    Boolean(String(secretToken || "").trim()) ||
    (accessToken !== undefined && String(accessToken).trim() !== (existente?.accessToken || "")) ||
    (baseUrl !== undefined && String(baseUrl).trim() !== (existente?.baseUrl || ""));

  if (!existente && !mexeuNaCredencial) {
    throw new AppError("Informe o access-token e o secret-access-token do GestãoClick.", 400);
  }

  if (mexeuNaCredencial) {
    // A fonte que vale ANTES de os tokens entrarem — ver o topo do arquivo.
    const antes = await fonteDaConsultaDeOs(companyId);

    // O mesmo caminho da tela de O.S.: confere o par no GestãoClick antes de
    // gravar e nunca grava secret recusado.
    await GestaoClickIntegrationService.salvar({
      companyId,
      baseUrl,
      accessToken,
      secretToken
    });

    if (!antes.escolhida && antes.fonte !== "gestaoclick") {
      const [setting, criado] = await Setting.findOrCreate({
        where: { companyId, key: CHAVE_DA_FONTE },
        defaults: { companyId, key: CHAVE_DA_FONTE, value: antes.fonte } as any
      });
      if (!criado) await setting.update({ value: antes.fonte });
      logger.info(
        `[gestaoclick-estoque] empresa ${companyId}: credencial salva pelo Estoque; ` +
          `consulta de O.S. do agente mantida em "${antes.fonte}"`
      );
    }
  }

  const atual = await buscarIntegracao(companyId, PROVIDER_GESTAOCLICK);
  const campos: any = {};
  if (active !== undefined) campos.active = Boolean(active);
  if (updatePrices !== undefined) campos.updatePrices = Boolean(updatePrices);
  if (updateNames !== undefined) campos.updateNames = Boolean(updateNames);
  if (createMissing !== undefined) campos.createMissing = Boolean(createMissing);
  if (stockGroups !== undefined) campos.stockGroups = listaDeTexto(stockGroups);
  if (stockCodes !== undefined) campos.stockCodes = listaDeTexto(stockCodes);

  if (atual) {
    if (Object.keys(campos).length) await atual.update(campos);
  } else {
    await StockIntegration.create({
      companyId,
      provider: PROVIDER_GESTAOCLICK,
      baseUrl: null,
      active: campos.active ?? true,
      updatePrices: campos.updatePrices ?? true,
      updateNames: campos.updateNames ?? true,
      createMissing: campos.createMissing ?? true,
      stockGroups: campos.stockGroups ?? null,
      stockCodes: campos.stockCodes ?? null
    } as any);
  }

  return mostrarEstoqueGestaoClick(companyId);
};

/**
 * Desliga o CATÁLOGO, e só ele. Os tokens ficam: a O.S. do agente, o cadastro
 * de lead e o aviso de situação dependem deles — para tirá-los, a tela de O.S.
 */
export const removerEstoqueGestaoClick = async (companyId: number): Promise<void> => {
  const atual = await buscarIntegracao(companyId, PROVIDER_GESTAOCLICK);
  if (atual) await atual.destroy();
};
