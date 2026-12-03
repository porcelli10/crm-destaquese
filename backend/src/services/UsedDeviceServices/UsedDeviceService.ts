import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import UsedDevice from "../../models/UsedDevice";
import DevicePrice from "../../models/DevicePrice";
import UsedDeviceCost from "../../models/UsedDeviceCost";
import UsedDevicePhoto from "../../models/UsedDevicePhoto";
import { urlDaFoto } from "./FotosDoAparelhoService";
import { precoSugerido } from "./TabelaDePrecosService";
import Product from "../../models/Product";
import Contact from "../../models/Contact";
import User from "../../models/User";
import Setting from "../../models/Setting";
import FinancialEntry from "../../models/FinancialEntry";
import MoveStockService from "../StockServices/MoveStockService";
import { diaCivil } from "../../helpers/periodoDoRelatorio";
import {
  ACESSORIOS_DA_COMPRA,
  ACESSORIOS_DA_VENDA,
  centavos,
  custoTotal,
  dinheiro,
  documentoFormatado,
  formaDePagamento,
  imeiValido,
  usaImei,
  tipoDeAparelho,
  rotuloDoIdentificador,
  ciclosDaBateria,
  lerCondicoes,
  listaDeChaves,
  normalizarImei,
  numero,
  numeroDoAparelho,
  resultadoDaVenda,
  rotuloDoAparelho,
  saudeDaBateria
} from "../../helpers/aparelhoUsado";
import { logger } from "../../utils/logger";

/*
 * Aparelhos usados: compra, custos antes da revenda, venda.
 *
 * ## O dinheiro passa pelo Caixa, e só uma vez
 *
 * - A COMPRA vira despesa paga ("Compra de aparelhos usados").
 * - A VENDA vira receita paga ("Venda de aparelhos usados").
 * - Custo AVULSO (assistência de terceiro, peça comprada fora) vira despesa,
 *   se a pessoa pedir — às vezes já foi lançado no Caixa à mão.
 * - Peça do ESTOQUE NÃO vira despesa: ela já foi paga quando entrou na loja
 *   (Compras). Lançá-la de novo contaria o mesmo dinheiro duas vezes. Ela sai
 *   do estoque pelo `MoveStockService`, como a baixa da O.S.
 *
 * O lucro do aparelho (venda − compra − custos) é calculado pelo próprio
 * aparelho e aparece no relatório de Margem.
 *
 * ## Sigilo de custo
 *
 * O custo só sai pela API para ADMIN (mesma régua da Margem). O termo de
 * venda, que vai para o cliente, nunca o tem.
 */

const CATEGORIA_COMPRA = "Compra de aparelhos usados";
const CATEGORIA_COMPRA_NOVO = "Compra de aparelhos novos";
const CATEGORIA_VENDA = "Venda de aparelhos usados";
const CATEGORIA_VENDA_NOVO = "Venda de aparelhos novos";

/** "usado" | "novo" (2026-12-03). Qualquer outro valor é usado. */
export const condicaoDoAparelho = (v: any): "usado" | "novo" =>
  String(v ?? "").toLowerCase() === "novo" ? "novo" : "usado";

const garantiaDoCadastro = (v: any): number | null => {
  if (v === undefined || v === null || v === "") return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 3650) {
    throw new AppError("Garantia inválida (dias, de 0 a 3650).");
  }
  return n;
};

/** "IMEI 123…" no texto do Caixa, ou nada quando o novo não tem IMEI. */
const identificadorNoCaixa = (a: UsedDevice) =>
  a.imei1 ? ` (${rotuloDoIdentificador(a.deviceType)} ${a.imei1})` : "";
const CATEGORIA_MANUTENCAO = "Manutenção de aparelhos usados";

export const CHAVE_CIDADE = "usedDeviceTermCity";
export const CHAVE_GARANTIA = "usedDeviceWarrantyDays";
export const GARANTIA_PADRAO = 90;

const texto = (v: any): string | null => {
  const t = String(v ?? "").trim();
  return t || null;
};

const hoje = (): string => diaCivil(Date.now());

const INCLUDES = [
  {
    model: UsedDeviceCost,
    as: "costs",
    include: [{ model: Product, attributes: ["id", "name", "sku"] }]
  },
  { model: User, as: "user", attributes: ["id", "name"] },
  { model: User, as: "soldBy", attributes: ["id", "name"] },
  // `separate`: consulta própria. Junto do hasMany de custos no mesmo JOIN, a
  // listagem paginada multiplicaria as linhas (custos x fotos).
  {
    model: UsedDevicePhoto,
    as: "photos",
    separate: true,
    attributes: ["id", "stage", "fileName", "userId", "createdAt"],
    order: [["id", "ASC"]]
  }
];

export const carregarAparelho = async (
  id: number | string,
  companyId: number
): Promise<UsedDevice> => {
  const aparelho = await UsedDevice.findOne({
    where: { id, companyId },
    include: INCLUDES as any,
    order: [[{ model: UsedDeviceCost, as: "costs" } as any, "id", "ASC"]]
  });
  if (!aparelho) throw new AppError("Aparelho não encontrado.", 404);
  return aparelho;
};

/**
 * O que a tela recebe. Montado por INCLUSÃO de propósito: um campo novo no
 * model não sai sozinho pela API.
 */
export const serializar = (a: UsedDevice, admin: boolean) => {
  const custos = (a.costs || []).map(c => ({
    id: c.id,
    kind: c.kind,
    productId: c.productId,
    productName: c.product ? c.product.name : null,
    description: c.description,
    quantity: numero(c.quantity),
    ...(admin
      ? { unitCost: numero(c.unitCost), totalCost: numero(c.totalCost) }
      : {}),
    lancadoNoCaixa: Boolean(c.financialEntryId),
    createdAt: c.createdAt
  }));

  const base = {
    id: a.id,
    number: a.number,
    numero: numeroDoAparelho(a.number),
    status: a.status,
    condition: condicaoDoAparelho(a.condition),
    warrantyPlanDays: a.warrantyPlanDays ?? null,
    warrantyNote: a.warrantyNote || null,
    rotulo: rotuloDoAparelho(a),
    brand: a.brand,
    model: a.model,
    capacity: a.capacity,
    color: a.color,
    imei1: a.imei1,
    imei2: a.imei2,
    imeiValido: a.imei1 && usaImei(a.deviceType) ? imeiValido(a.imei1) : null,
    deviceType: tipoDeAparelho(a.deviceType),
    identificador: rotuloDoIdentificador(a.deviceType),
    batteryHealth: a.batteryHealth,
    batteryCycles: a.batteryCycles ?? null,
    accessories: listaDeChaves(a.accessories, ACESSORIOS_DA_COMPRA),
    accessoriesOther: a.accessoriesOther,
    conditions: lerCondicoes(a.conditions),
    technicalNote: a.technicalNote,
    notes: a.notes,
    purchasedAt: a.purchasedAt,
    sellerName: a.sellerName,
    sellerDocument: a.sellerDocument,
    sellerRg: a.sellerRg,
    sellerPhone: a.sellerPhone,
    sellerAddress: a.sellerAddress,
    sellerContactId: a.sellerContactId,
    askingPrice: a.askingPrice === null ? null : numero(a.askingPrice),
    salePrice: a.salePrice === null ? null : numero(a.salePrice),
    soldAt: a.soldAt,
    buyerName: a.buyerName,
    buyerDocument: a.buyerDocument,
    buyerRg: a.buyerRg,
    buyerPhone: a.buyerPhone,
    buyerAddress: a.buyerAddress,
    buyerContactId: a.buyerContactId,
    salePaymentMethod: a.salePaymentMethod,
    saleAccessories: listaDeChaves(a.saleAccessories, ACESSORIOS_DA_VENDA),
    warrantyDays: a.warrantyDays,
    user: a.user ? { id: a.user.id, name: a.user.name } : null,
    soldBy: a.soldBy ? { id: a.soldBy.id, name: a.soldBy.name } : null,
    costs: custos,
    photos: (a.photos || []).map(p => ({
      id: p.id,
      stage: p.stage,
      url: urlDaFoto(p.fileName),
      userId: p.userId,
      createdAt: p.createdAt
    })),
    createdAt: a.createdAt
  };

  if (!admin) return base;

  const totalDeCustos = centavos(
    (a.costs || []).reduce((s, c) => s + numero(c.totalCost), 0)
  );

  return {
    ...base,
    purchasePrice: numero(a.purchasePrice),
    costsTotal: totalDeCustos,
    totalCost: custoTotal(a.purchasePrice, a.costs || []),
    resultado:
      a.status === "vendido"
        ? resultadoDaVenda(a.salePrice, a.purchasePrice, a.costs || [])
        : null
  };
};

// ---------- Configuração ----------

export const lerConfiguracao = async (companyId: number) => {
  const linhas = await Setting.findAll({
    where: { companyId, key: { [Op.in]: [CHAVE_CIDADE, CHAVE_GARANTIA] } }
  });
  const valor = (k: string) => linhas.find(l => l.key === k)?.value;
  const garantia = Math.round(Number(valor(CHAVE_GARANTIA)));
  return {
    cidade: texto(valor(CHAVE_CIDADE)),
    garantiaDias: Number.isFinite(garantia) && garantia >= 0 ? garantia : GARANTIA_PADRAO
  };
};

export const salvarConfiguracao = async (
  companyId: number,
  dados: { cidade?: any; garantiaDias?: any }
) => {
  const gravar = async (key: string, value: string) => {
    const [linha] = await Setting.findOrCreate({
      where: { companyId, key },
      defaults: { companyId, key, value } as any
    });
    if (linha.value !== value) await linha.update({ value });
  };

  if (dados.cidade !== undefined) {
    await gravar(CHAVE_CIDADE, texto(dados.cidade) || "");
  }
  if (dados.garantiaDias !== undefined) {
    const n = Math.round(Number(dados.garantiaDias));
    if (!Number.isFinite(n) || n < 0 || n > 3650) {
      throw new AppError("Informe a garantia em dias (0 a 3650).");
    }
    await gravar(CHAVE_GARANTIA, String(n));
  }
  return lerConfiguracao(companyId);
};

// ---------- Listagem ----------

interface Listagem {
  companyId: number;
  admin: boolean;
  status?: string;
  condicao?: string;
  searchParam?: string;
  pageNumber?: string | number;
}

const POR_PAGINA = 30;

export const listarAparelhos = async ({
  companyId,
  admin,
  status,
  condicao,
  searchParam,
  pageNumber
}: Listagem) => {
  const where: any = { companyId };

  if (condicao === "novo" || condicao === "usado") where.condition = condicao;

  if (status && ["disponivel", "vendido", "cancelado"].includes(status)) {
    where.status = status;
  } else {
    where.status = { [Op.ne]: "cancelado" };
  }

  const busca = texto(searchParam);
  if (busca) {
    const digitos = busca.replace(/\D/g, "");
    const termo = `%${busca}%`;
    where[Op.or] = [
      { model: { [Op.iLike]: termo } },
      { brand: { [Op.iLike]: termo } },
      { color: { [Op.iLike]: termo } },
      { sellerName: { [Op.iLike]: termo } },
      { buyerName: { [Op.iLike]: termo } },
      ...(digitos.length >= 4
        ? [
            { imei1: { [Op.like]: `%${digitos}%` } },
            { imei2: { [Op.like]: `%${digitos}%` } }
          ]
        : [{ imei1: { [Op.iLike]: termo } }])
    ];
    const n = Number(busca);
    if (Number.isInteger(n) && n > 0 && n < 1000000) where[Op.or].push({ number: n });
  }

  const pagina = Math.max(1, Number(pageNumber) || 1);

  const { rows, count } = await UsedDevice.findAndCountAll({
    where,
    include: INCLUDES as any,
    distinct: true,
    order: [
      ["status", "ASC"],
      ["number", "DESC"]
    ],
    limit: POR_PAGINA,
    offset: (pagina - 1) * POR_PAGINA
  });

  // O resumo é do estoque da empresa inteira, não da página.
  const disponiveis = await UsedDevice.findAll({
    where: { companyId, status: "disponivel" },
    include: [{ model: UsedDeviceCost, as: "costs", attributes: ["totalCost"] }]
  });

  return {
    devices: rows.map(r => serializar(r, admin)),
    count,
    hasMore: count > pagina * POR_PAGINA,
    resumo: {
      disponiveis: disponiveis.length,
      ...(admin
        ? {
            custoEmEstoque: centavos(
              disponiveis.reduce((s, a) => s + custoTotal(a.purchasePrice, a.costs || []), 0)
            ),
            precoPedidoEmEstoque: centavos(
              disponiveis.reduce((s, a) => s + numero(a.askingPrice), 0)
            )
          }
        : {})
    }
  };
};

// ---------- Compra ----------

const contatoDaEmpresa = async (
  contactId: any,
  companyId: number
): Promise<number | null> => {
  if (contactId === null || contactId === undefined || contactId === "") return null;
  const contato = await Contact.findOne({
    where: { id: contactId, companyId },
    attributes: ["id"]
  });
  if (!contato) throw new AppError("Contato não encontrado nesta empresa.");
  return contato.id;
};

/** Recusa IMEI que já está em outro aparelho DISPONÍVEL da empresa. */
const conferirImeiLivre = async (
  companyId: number,
  imeis: (string | null)[],
  ignorarId?: number
) => {
  const lista = imeis.filter(Boolean) as string[];
  if (!lista.length) return;
  const outro = await UsedDevice.findOne({
    where: {
      companyId,
      status: "disponivel",
      ...(ignorarId ? { id: { [Op.ne]: ignorarId } } : {}),
      [Op.or]: [{ imei1: { [Op.in]: lista } }, { imei2: { [Op.in]: lista } }]
    },
    attributes: ["id", "number"]
  });
  if (outro) {
    throw new AppError(
      `Este IMEI / número de série já está no estoque (aparelho nº ${numeroDoAparelho(outro.number)}).`
    );
  }
};

/** Campos descritivos comuns à compra e à edição. */
const camposDoAparelho = (d: Record<string, any>) => {
  const campos: Record<string, any> = {};
  const copia = (k: string) => {
    if (d[k] !== undefined) campos[k] = texto(d[k]);
  };
  [
    "brand",
    "model",
    "capacity",
    "color",
    "accessoriesOther",
    "technicalNote",
    "notes",
    "sellerName",
    "sellerRg",
    "sellerPhone",
    "sellerAddress"
  ].forEach(copia);

  if (d.imei1 !== undefined) campos.imei1 = normalizarImei(d.imei1);
  if (d.imei2 !== undefined) campos.imei2 = normalizarImei(d.imei2);
  if (d.sellerDocument !== undefined) campos.sellerDocument = documentoFormatado(d.sellerDocument);
  if (d.batteryHealth !== undefined) campos.batteryHealth = saudeDaBateria(d.batteryHealth);
  if (d.batteryCycles !== undefined) campos.batteryCycles = ciclosDaBateria(d.batteryCycles);
  if (d.deviceType !== undefined) campos.deviceType = tipoDeAparelho(d.deviceType);
  if (d.condition !== undefined) campos.condition = condicaoDoAparelho(d.condition);
  if (d.warrantyPlanDays !== undefined) campos.warrantyPlanDays = garantiaDoCadastro(d.warrantyPlanDays);
  if (d.warrantyNote !== undefined) campos.warrantyNote = texto(d.warrantyNote);
  if (d.accessories !== undefined) {
    campos.accessories = JSON.stringify(listaDeChaves(d.accessories, ACESSORIOS_DA_COMPRA));
  }
  if (d.conditions !== undefined) campos.conditions = JSON.stringify(lerCondicoes(d.conditions));
  if (d.askingPrice !== undefined) {
    const v = dinheiro(d.askingPrice);
    campos.askingPrice = v > 0 ? v : null;
  }
  return campos;
};

const proximoNumero = async (companyId: number): Promise<number> => {
  const ultimo = await UsedDevice.findOne({
    where: { companyId },
    order: [["number", "DESC"]],
    attributes: ["number"]
  });
  return (ultimo?.number || 0) + 1;
};

interface Compra {
  companyId: number;
  userId: number;
  dados: Record<string, any>;
}

export const comprarAparelho = async ({ companyId, userId, dados }: Compra) => {
  const campos = camposDoAparelho(dados);
  const novo = condicaoDoAparelho(dados.condition) === "novo";
  campos.condition = novo ? "novo" : "usado";

  if (!campos.model) throw new AppError("Informe a marca/modelo do aparelho.");
  // IMEI e vendedor são opcionais, no novo e no usado (decisão do Fabio,
  // 2026-12-03): o seminovo que a loja já tinha entra sem eles. O termo de
  // aquisição é que exige vendedor (ver o controller).

  // Custo opcional (decisão do Fabio, 2026-12-03): sem ele o aparelho entra
  // com custo 0 e nada vai para o Caixa. O lucro na Margem fica = preço até
  // alguém informar o custo.
  const preco = dinheiro(dados.purchasePrice);

  // Sem preço de venda digitado, vale o da tabela de preços da loja.
  if (!campos.askingPrice) {
    campos.askingPrice = await precoSugerido(
      companyId,
      campos.condition,
      campos.model,
      campos.capacity,
      campos.color
    );
  }

  const sellerContactId = await contatoDaEmpresa(dados.sellerContactId, companyId);
  await conferirImeiLivre(companyId, [campos.imei1, campos.imei2]);

  const sellerDocument = documentoFormatado(dados.sellerDocument);

  let aparelho: UsedDevice | null = null;

  // Número sequencial por empresa; duas compras no mesmo instante disputam o
  // mesmo número, e o índice único decide — quem perde tenta de novo.
  for (let tentativa = 0; tentativa < 3 && !aparelho; tentativa += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      aparelho = await UsedDevice.create({
        ...campos,
        companyId,
        number: await proximoNumero(companyId),
        status: "disponivel",
        purchasePrice: preco,
        purchasedAt: new Date(),
        sellerDocument,
        sellerContactId,
        userId
      } as any);
    } catch (err: any) {
      const indice = String(err?.parent?.constraint || err?.original?.constraint || "");
      if (err?.name === "SequelizeUniqueConstraintError" && indice.includes("number")) {
        // eslint-disable-next-line no-continue
        continue;
      }
      if (err?.name === "SequelizeUniqueConstraintError" && indice.includes("imei")) {
        throw new AppError(
          `Este ${rotuloDoIdentificador(campos.deviceType)} já está no estoque.`
        );
      }
      throw err;
    }
  }

  if (!aparelho) throw new AppError("Não foi possível numerar o aparelho. Tente de novo.");

  if (preco <= 0) return carregarAparelho(aparelho.id, companyId);

  const entrada = await FinancialEntry.create({
    companyId,
    type: "despesa",
    description: `Compra do aparelho${novo ? " novo" : ""} nº ${numeroDoAparelho(aparelho.number)} — ${rotuloDoAparelho(aparelho)}${identificadorNoCaixa(aparelho)}`,
    category: novo ? CATEGORIA_COMPRA_NOVO : CATEGORIA_COMPRA,
    amount: preco,
    dueDate: hoje(),
    paidAt: hoje(),
    paymentMethod: formaDePagamento(dados.purchasePaymentMethod),
    notes: aparelho.sellerName
      ? `Vendedor: ${aparelho.sellerName}${sellerDocument ? ` (${sellerDocument})` : ""}`
      : null,
    contactId: sellerContactId,
    userId
  } as any);

  await aparelho.update({ purchaseEntryId: entrada.id });

  return carregarAparelho(aparelho.id, companyId);
};

// ---------- Entrada no estoque pela tabela de preços ----------

const MAX_UNIDADES_POR_VEZ = 50;
const MAX_UNIDADES_NO_LOTE = 300;

/**
 * "Adicionar ao estoque" em massa pela tabela (2026-12-03, Fast Buy Cell):
 * cada linha com quantidade vira N unidades, cada uma pelo caminho de sempre
 * (`comprarAparelho`, com número e o preço da tabela). Sem custo nem garantia
 * — completados depois em cada aparelho, se a loja quiser. Lacrado entra como novo;
 * seminovo entra como usado, sem vendedor — a loja já tinha o aparelho.
 */
export const adicionarAoEstoquePelaTabela = async ({
  companyId,
  userId,
  itens
}: {
  companyId: number;
  userId: number;
  itens: { id: any; quantidade: any }[];
}) => {
  if (!Array.isArray(itens) || !itens.length) {
    throw new AppError("Informe a quantidade de pelo menos um modelo.");
  }

  // Tudo conferido ANTES de criar o primeiro: um id errado na linha 20 não
  // pode deixar metade do lote no estoque.
  const pedidos: { linha: DevicePrice; quantidade: number }[] = [];
  let total = 0;
  for (const item of itens) {
    const quantidade = Math.round(Number(item?.quantidade));
    if (!quantidade) continue;
    if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > MAX_UNIDADES_POR_VEZ) {
      throw new AppError(`Quantidade inválida (1 a ${MAX_UNIDADES_POR_VEZ} por modelo).`);
    }
    // eslint-disable-next-line no-await-in-loop
    const linha = await DevicePrice.findOne({ where: { id: item.id, companyId } });
    if (!linha || !["seminovo", "lacrado"].includes(linha.kind)) {
      throw new AppError("Modelo não encontrado na tabela de preços.", 404);
    }
    pedidos.push({ linha, quantidade });
    total += quantidade;
  }
  if (!pedidos.length) throw new AppError("Informe a quantidade de pelo menos um modelo.");
  if (total > MAX_UNIDADES_NO_LOTE) {
    throw new AppError(`No máximo ${MAX_UNIDADES_NO_LOTE} aparelhos por vez.`);
  }

  const criados: UsedDevice[] = [];
  for (const { linha, quantidade } of pedidos) {
    for (let i = 0; i < quantidade; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const aparelho = await comprarAparelho({
        companyId,
        userId,
        dados: {
          condition: linha.kind === "lacrado" ? "novo" : "usado",
          deviceType: "celular",
          brand: /iphone/i.test(linha.model) ? "Apple" : null,
          model: linha.model,
          capacity: linha.capacity,
          color: linha.color,
          askingPrice: linha.price
        }
      });
      criados.push(aparelho);
    }
  }
  return criados;
};

// ---------- Edição ----------

export const atualizarAparelho = async (
  id: number | string,
  companyId: number,
  dados: Record<string, any>,
  admin: boolean
) => {
  const aparelho = await carregarAparelho(id, companyId);
  if (aparelho.status === "cancelado") {
    throw new AppError("Aparelho cancelado não pode ser editado.");
  }

  const campos = camposDoAparelho(dados);
  const novo = (campos.condition ?? condicaoDoAparelho(aparelho.condition)) === "novo";

  if (campos.model === null) throw new AppError("Informe a marca/modelo do aparelho.");

  if (dados.sellerContactId !== undefined) {
    campos.sellerContactId = await contatoDaEmpresa(dados.sellerContactId, companyId);
  }

  if (aparelho.status === "disponivel" && (campos.imei1 || campos.imei2)) {
    await conferirImeiLivre(
      companyId,
      [campos.imei1 ?? aparelho.imei1, campos.imei2 ?? aparelho.imei2],
      aparelho.id
    );
  }

  // O valor pago é custo: só admin corrige, e a despesa do Caixa acompanha.
  if (dados.purchasePrice !== undefined && admin) {
    const preco = dinheiro(dados.purchasePrice);
    if (preco !== numero(aparelho.purchasePrice)) {
      campos.purchasePrice = preco;
      if (aparelho.purchaseEntryId && preco > 0) {
        await FinancialEntry.update(
          { amount: preco },
          { where: { id: aparelho.purchaseEntryId, companyId } }
        );
      } else if (aparelho.purchaseEntryId) {
        // Custo zerado: a despesa sai do Caixa.
        await FinancialEntry.destroy({ where: { id: aparelho.purchaseEntryId, companyId } });
        campos.purchaseEntryId = null;
      } else if (preco > 0) {
        // Entrou sem custo (ex.: pela tabela) e agora ganhou: lança a despesa.
        const entrada = await FinancialEntry.create({
          companyId,
          type: "despesa",
          description: `Compra do aparelho${novo ? " novo" : ""} nº ${numeroDoAparelho(aparelho.number)} — ${rotuloDoAparelho(aparelho)}${identificadorNoCaixa(aparelho)}`,
          category: novo ? CATEGORIA_COMPRA_NOVO : CATEGORIA_COMPRA,
          amount: preco,
          dueDate: hoje(),
          paidAt: hoje(),
          userId: aparelho.userId
        } as any);
        campos.purchaseEntryId = entrada.id;
      }
    }
  }

  await aparelho.update(campos);
  return carregarAparelho(aparelho.id, companyId);
};

// ---------- Custos antes da revenda ----------

interface NovoCusto {
  companyId: number;
  userId: number;
  deviceId: number | string;
  dados: Record<string, any>;
}

export const adicionarCusto = async ({ companyId, userId, deviceId, dados }: NovoCusto) => {
  const aparelho = await carregarAparelho(deviceId, companyId);
  if (aparelho.status !== "disponivel") {
    throw new AppError("Só dá para lançar custo em aparelho disponível no estoque.");
  }

  const rotulo = `aparelho nº ${numeroDoAparelho(aparelho.number)} (IMEI ${aparelho.imei1 || "-"})`;

  if (dados.kind === "estoque") {
    const quantidade = numero(dados.quantity) || 1;
    if (quantidade <= 0) throw new AppError("Quantidade inválida.");

    const produto = await Product.findOne({ where: { id: dados.productId, companyId } });
    if (!produto) throw new AppError("Peça não encontrada no estoque.");
    if (produto.type === "servico") {
      throw new AppError("Serviço não sai do estoque — lance como custo avulso.");
    }

    // O custo é o MÉDIO no instante da baixa (o que a peça custou de fato),
    // fotografado na linha: compras futuras mudam o médio, não este aparelho.
    const unitario = numero(produto.avgCost) || numero(produto.costPrice);

    const movimento = await MoveStockService({
      companyId,
      productId: produto.id,
      type: "saida",
      quantity: quantidade,
      unitCost: unitario,
      reason: `Aplicada no ${rotulo}`,
      userId
    });

    if (!movimento.ok) {
      throw new AppError(
        movimento.motivo === "sem_saldo"
          ? `Sem saldo de "${produto.name}" no estoque (saldo ${numero(produto.stock)}).`
          : "Não foi possível baixar a peça do estoque."
      );
    }

    await UsedDeviceCost.create({
      companyId,
      usedDeviceId: aparelho.id,
      kind: "estoque",
      productId: produto.id,
      description: produto.name,
      quantity: quantidade,
      unitCost: unitario,
      totalCost: centavos(unitario * quantidade),
      userId
    } as any);

    if (!unitario) {
      logger.warn(
        `[aparelho-usado] peça ${produto.id} aplicada no aparelho ${aparelho.id} sem custo cadastrado`
      );
    }
  } else {
    const descricao = texto(dados.description);
    if (!descricao) throw new AppError("Descreva o custo (ex.: troca de tela na assistência X).");
    const valor = dinheiro(dados.unitCost);
    if (valor <= 0) throw new AppError("Informe o valor do custo.");

    let financialEntryId: number | null = null;

    // Ausente = lança: é dinheiro que saiu, e quem não quer lançar desmarca.
    if (dados.lancarNoCaixa !== false && dados.lancarNoCaixa !== "false") {
      const entrada = await FinancialEntry.create({
        companyId,
        type: "despesa",
        description: `${descricao} — ${rotulo}`,
        category: CATEGORIA_MANUTENCAO,
        amount: valor,
        dueDate: hoje(),
        paidAt: hoje(),
        userId
      } as any);
      financialEntryId = entrada.id;
    }

    await UsedDeviceCost.create({
      companyId,
      usedDeviceId: aparelho.id,
      kind: "avulso",
      description: descricao,
      quantity: 1,
      unitCost: valor,
      totalCost: valor,
      financialEntryId,
      userId
    } as any);
  }

  return carregarAparelho(aparelho.id, companyId);
};

/** Desfaz um custo: a peça volta ao estoque, a despesa avulsa sai do Caixa. */
const desfazerCusto = async (
  custo: UsedDeviceCost,
  companyId: number,
  userId: number | null,
  motivo: string
) => {
  if (custo.kind === "estoque" && custo.productId) {
    const volta = await MoveStockService({
      companyId,
      productId: custo.productId,
      type: "entrada",
      quantity: numero(custo.quantity),
      unitCost: numero(custo.unitCost),
      reason: motivo,
      userId
    });
    if (!volta.ok) {
      logger.warn(
        `[aparelho-usado] custo ${custo.id}: peça ${custo.productId} não voltou ao estoque (${volta.motivo})`
      );
    }
  }
  if (custo.financialEntryId) {
    await FinancialEntry.destroy({ where: { id: custo.financialEntryId, companyId } });
  }
  await custo.destroy();
};

export const removerCusto = async (
  deviceId: number | string,
  costId: number | string,
  companyId: number,
  userId: number
) => {
  const aparelho = await carregarAparelho(deviceId, companyId);
  if (aparelho.status !== "disponivel") {
    throw new AppError("Aparelho vendido: os custos já fazem parte do resultado da venda.");
  }
  const custo = await UsedDeviceCost.findOne({
    where: { id: costId, usedDeviceId: aparelho.id, companyId }
  });
  if (!custo) throw new AppError("Custo não encontrado.", 404);

  await desfazerCusto(
    custo,
    companyId,
    userId,
    `Removida do aparelho nº ${numeroDoAparelho(aparelho.number)}`
  );
  return carregarAparelho(aparelho.id, companyId);
};

// ---------- Venda ----------

interface Venda {
  companyId: number;
  userId: number;
  deviceId: number | string;
  dados: Record<string, any>;
}

export const venderAparelho = async ({ companyId, userId, deviceId, dados }: Venda) => {
  const aparelho = await carregarAparelho(deviceId, companyId);
  if (aparelho.status !== "disponivel") {
    throw new AppError("Este aparelho não está disponível para venda.");
  }

  const preco = dinheiro(dados.salePrice);
  if (preco <= 0) throw new AppError("Informe o valor da venda.");

  const buyerName = texto(dados.buyerName);
  if (!buyerName) throw new AppError("Informe o nome do comprador.");

  const buyerContactId = await contatoDaEmpresa(dados.buyerContactId, companyId);
  const config = await lerConfiguracao(companyId);

  // Sem garantia digitada na venda: a do cadastro, senão a padrão da loja.
  const garantia =
    dados.warrantyDays === undefined || dados.warrantyDays === null || dados.warrantyDays === ""
      ? aparelho.warrantyPlanDays ?? config.garantiaDias
      : Math.round(Number(dados.warrantyDays));
  if (!Number.isFinite(garantia) || garantia < 0 || garantia > 3650) {
    throw new AppError("Garantia inválida (dias).");
  }

  const pagamento = formaDePagamento(dados.salePaymentMethod);
  const agora = new Date();

  // Condicional no banco: dois cliques em "Vender" (ou dois balcões) não
  // vendem o mesmo aparelho duas vezes nem lançam duas receitas.
  const [afetadas] = await UsedDevice.update(
    {
      status: "vendido",
      salePrice: preco,
      soldAt: agora,
      buyerName,
      buyerDocument: documentoFormatado(dados.buyerDocument),
      buyerRg: texto(dados.buyerRg),
      buyerPhone: texto(dados.buyerPhone),
      buyerAddress: texto(dados.buyerAddress),
      buyerContactId,
      salePaymentMethod: pagamento,
      saleAccessories: JSON.stringify(listaDeChaves(dados.saleAccessories, ACESSORIOS_DA_VENDA)),
      warrantyDays: garantia,
      soldByUserId: userId,
      ...(dados.batteryHealth !== undefined
        ? { batteryHealth: saudeDaBateria(dados.batteryHealth) }
        : {})
    } as any,
    { where: { id: aparelho.id, companyId, status: "disponivel" } }
  );

  if (!afetadas) throw new AppError("Este aparelho acabou de ser vendido por outra pessoa.");

  const entrada = await FinancialEntry.create({
    companyId,
    type: "receita",
    description: `Venda do aparelho${aparelho.condition === "novo" ? " novo" : ""} nº ${numeroDoAparelho(aparelho.number)} — ${rotuloDoAparelho(aparelho)}${identificadorNoCaixa(aparelho)}`,
    category: aparelho.condition === "novo" ? CATEGORIA_VENDA_NOVO : CATEGORIA_VENDA,
    amount: preco,
    dueDate: hoje(),
    paidAt: hoje(),
    paymentMethod: pagamento,
    notes: `Comprador: ${buyerName}`,
    contactId: buyerContactId,
    userId
  } as any);

  await UsedDevice.update(
    { saleEntryId: entrada.id },
    { where: { id: aparelho.id, companyId } }
  );

  return carregarAparelho(aparelho.id, companyId);
};

/** Admin: o aparelho volta ao estoque e a receita sai do Caixa. */
export const desfazerVenda = async (deviceId: number | string, companyId: number) => {
  const aparelho = await carregarAparelho(deviceId, companyId);
  if (aparelho.status !== "vendido") throw new AppError("Este aparelho não está vendido.");

  await conferirImeiLivre(companyId, [aparelho.imei1, aparelho.imei2], aparelho.id);

  if (aparelho.saleEntryId) {
    await FinancialEntry.destroy({ where: { id: aparelho.saleEntryId, companyId } });
  }

  await aparelho.update({
    status: "disponivel",
    salePrice: null,
    soldAt: null,
    buyerName: null,
    buyerDocument: null,
    buyerRg: null,
    buyerPhone: null,
    buyerAddress: null,
    buyerContactId: null,
    salePaymentMethod: null,
    saleAccessories: null,
    warrantyDays: null,
    saleEntryId: null,
    soldByUserId: null
  } as any);

  return carregarAparelho(aparelho.id, companyId);
};

/**
 * Admin: compra lançada por engano. As peças aplicadas voltam ao estoque, as
 * despesas (compra e custos avulsos) saem do Caixa. A linha fica, como
 * "cancelado", para o número não ser reaproveitado.
 */
export const cancelarCompra = async (
  deviceId: number | string,
  companyId: number,
  userId: number
) => {
  const aparelho = await carregarAparelho(deviceId, companyId);
  if (aparelho.status !== "disponivel") {
    throw new AppError("Só dá para cancelar aparelho que ainda está no estoque.");
  }

  for (const custo of aparelho.costs || []) {
    // eslint-disable-next-line no-await-in-loop
    await desfazerCusto(
      custo,
      companyId,
      userId,
      `Compra do aparelho nº ${numeroDoAparelho(aparelho.number)} cancelada`
    );
  }

  if (aparelho.purchaseEntryId) {
    await FinancialEntry.destroy({ where: { id: aparelho.purchaseEntryId, companyId } });
  }

  await aparelho.update({ status: "cancelado", purchaseEntryId: null });
  return carregarAparelho(aparelho.id, companyId);
};
