import XLSX from "xlsx";

import AppError from "../../errors/AppError";
import DevicePrice from "../../models/DevicePrice";
import Setting from "../../models/Setting";
import UsedDevice from "../../models/UsedDevice";
import {
  LinhaDePreco,
  TaxasDeCartao,
  TipoDePreco,
  chaveDoModelo,
  lerPlanilhaDeAparelhos,
  mensagemPronta,
  parcelamento,
  separarModelo,
  taxasValidas
} from "../../helpers/tabelaDeAparelhos";
import { textoDoCsv } from "../../helpers/textoDoCsv";

/*
 * Tabela de preços de aparelhos (2026-12-03, Fast Buy Cell).
 *
 * - seminovo / lacrado: preço de venda de REFERÊNCIA por modelo, sugerido ao
 *   cadastrar o aparelho. O que se vende continua sendo o que está em
 *   UsedDevices, com o preço de cada unidade (decisão do Fabio: "só o que
 *   está em estoque").
 * - troca: quanto a loja paga no aparelho do cliente.
 * - taxas da maquininha e regras da troca: Settings (por empresa).
 */

export const TIPOS: TipoDePreco[] = ["seminovo", "lacrado", "troca"];
const CHAVE_TAXAS = "aparelhosTaxasCartao";
const CHAVE_REGRAS = "aparelhosRegrasTroca";
// A mensagem pronta da loja por tipo (cabeçalho + bloco do aparelho + rodapé),
// com {{modelo}}, {{parcela12}} e {{avista}}. É ela que o agente envia.
const CHAVE_MSG_SEMINOVO = "aparelhosMensagemSeminovo";
const CHAVE_MSG_LACRADO = "aparelhosMensagemLacrado";
const MAX_MENSAGEM = 3000;
const MAX_LINHAS = 500;

const numero = (v: any) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const lerSetting = async (companyId: number, key: string) => {
  const s = await Setting.findOne({ where: { companyId, key } });
  return s?.value ?? null;
};

const gravarSetting = async (companyId: number, key: string, value: string) => {
  const [s, criado] = await Setting.findOrCreate({
    where: { companyId, key },
    defaults: { companyId, key, value } as any
  });
  if (!criado) await s.update({ value });
};

export const lerTaxas = async (companyId: number): Promise<TaxasDeCartao> => {
  const bruto = await lerSetting(companyId, CHAVE_TAXAS);
  if (!bruto) return {};
  try {
    return taxasValidas(JSON.parse(bruto));
  } catch {
    return {};
  }
};

const serializar = (p: DevicePrice) => ({
  id: p.id,
  kind: p.kind,
  model: p.model,
  capacity: p.capacity,
  color: p.color,
  price: numero(p.price)
});

export const lerTabela = async (companyId: number) => {
  const linhas = await DevicePrice.findAll({
    where: { companyId },
    order: [
      ["kind", "ASC"],
      ["position", "ASC"],
      ["id", "ASC"]
    ]
  });
  const porTipo = (k: string) => linhas.filter(l => l.kind === k).map(serializar);
  return {
    seminovo: porTipo("seminovo"),
    lacrado: porTipo("lacrado"),
    troca: porTipo("troca"),
    taxas: await lerTaxas(companyId),
    regrasTroca: (await lerSetting(companyId, CHAVE_REGRAS)) || "",
    mensagemSeminovo: (await lerSetting(companyId, CHAVE_MSG_SEMINOVO)) || "",
    mensagemLacrado: (await lerSetting(companyId, CHAVE_MSG_LACRADO)) || ""
  };
};

/** Confere uma linha vinda da tela; devolve o erro ou a linha limpa. */
const linhaValida = (kind: TipoDePreco, l: any, i: number): LinhaDePreco | string => {
  const partes = separarModelo(l?.model, kind === "troca");
  if (!partes) return `Linha ${i + 1}: informe o modelo.`;
  const preco = Math.round(numero(String(l?.price ?? "").replace(",", ".")) * 100) / 100;
  if (!(preco > 0)) return `Linha ${i + 1} (${partes.model}): informe o valor.`;
  const cap = String(l?.capacity ?? "").trim();
  const cor = String(l?.color ?? "").trim();
  return {
    kind,
    model: partes.model,
    capacity: cap ? (separarModelo(`x ${cap}`, true)?.capacity || cap) : partes.capacity,
    color: cor || partes.color,
    price: preco
  };
};

/**
 * Grava a lista INTEIRA de um tipo, numa transação, validada antes de apagar
 * — um valor errado na linha 30 não pode zerar a tabela.
 */
export const salvarTabela = async (
  companyId: number,
  kind: any,
  linhas: any[]
) => {
  if (!TIPOS.includes(kind)) throw new AppError("Tipo de tabela inválido.");
  if (!Array.isArray(linhas)) throw new AppError("Envie a lista de linhas.");
  if (linhas.length > MAX_LINHAS) throw new AppError(`No máximo ${MAX_LINHAS} linhas.`);

  const erros: string[] = [];
  const limpas: LinhaDePreco[] = [];
  linhas.forEach((l, i) => {
    const r = linhaValida(kind, l, i);
    if (typeof r === "string") erros.push(r);
    else limpas.push(r);
  });
  if (erros.length) throw new AppError(erros.slice(0, 8).join("\n"));

  await DevicePrice.sequelize!.transaction(async transaction => {
    await DevicePrice.destroy({ where: { companyId, kind }, transaction });
    await DevicePrice.bulkCreate(
      limpas.map((l, position) => ({ ...l, companyId, position })) as any,
      { transaction }
    );
  });

  return lerTabela(companyId);
};

export const salvarConfiguracaoDaTabela = async (
  companyId: number,
  dados: { taxas?: any; regrasTroca?: any; mensagemSeminovo?: any; mensagemLacrado?: any }
) => {
  if (dados.mensagemSeminovo !== undefined) {
    await gravarSetting(companyId, CHAVE_MSG_SEMINOVO, String(dados.mensagemSeminovo ?? "").slice(0, MAX_MENSAGEM));
  }
  if (dados.mensagemLacrado !== undefined) {
    await gravarSetting(companyId, CHAVE_MSG_LACRADO, String(dados.mensagemLacrado ?? "").slice(0, MAX_MENSAGEM));
  }
  if (dados.taxas !== undefined) {
    await gravarSetting(companyId, CHAVE_TAXAS, JSON.stringify(taxasValidas(dados.taxas)));
  }
  if (dados.regrasTroca !== undefined) {
    await gravarSetting(
      companyId,
      CHAVE_REGRAS,
      String(dados.regrasTroca ?? "").slice(0, 2000)
    );
  }
  return lerTabela(companyId);
};

/** Lê a planilha enviada (XLSX/XLS/CSV) e, fora da simulação, substitui tudo. */
export const importarPlanilha = async (
  companyId: number,
  arquivo: { buffer: Buffer; originalname: string },
  simular: boolean
) => {
  let linhasCruas: any[][];
  try {
    const ehTexto = /\.(csv|txt)$/i.test(arquivo.originalname || "");
    const wb = ehTexto
      ? XLSX.read(textoDoCsv(arquivo.buffer), { type: "string" })
      : XLSX.read(arquivo.buffer, { type: "buffer" });
    linhasCruas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {
      header: 1,
      defval: ""
    });
  } catch {
    throw new AppError("Não consegui ler o arquivo. Envie a planilha em XLSX, XLS ou CSV.");
  }

  const lida = lerPlanilhaDeAparelhos(linhasCruas);
  const contagem = TIPOS.reduce(
    (acc, k) => ({ ...acc, [k]: lida.linhas.filter(l => l.kind === k).length }),
    {} as Record<string, number>
  );

  if (!lida.linhas.length) {
    throw new AppError(
      'Não achei as tabelas na planilha. Ela precisa dos títulos "VALORES SEMINOVOS", "VALORES LACRADOS" ou "Valor Aparelho na TROCA".'
    );
  }

  if (!simular) {
    await DevicePrice.sequelize!.transaction(async transaction => {
      for (const kind of TIPOS) {
        const doTipo = lida.linhas.filter(l => l.kind === kind);
        // Bloco que não veio na planilha não apaga o que já existe.
        if (!doTipo.length) continue;
        // eslint-disable-next-line no-await-in-loop
        await DevicePrice.destroy({ where: { companyId, kind }, transaction });
        // eslint-disable-next-line no-await-in-loop
        await DevicePrice.bulkCreate(
          doTipo.map((l, position) => ({ ...l, companyId, position })) as any,
          { transaction }
        );
      }
    });
    if (Object.keys(lida.taxas).length) {
      await gravarSetting(companyId, CHAVE_TAXAS, JSON.stringify(lida.taxas));
    }
    if (lida.regrasTroca) await gravarSetting(companyId, CHAVE_REGRAS, lida.regrasTroca);
    if (lida.mensagens.seminovo) {
      await gravarSetting(companyId, CHAVE_MSG_SEMINOVO, lida.mensagens.seminovo.slice(0, MAX_MENSAGEM));
    }
    if (lida.mensagens.lacrado) {
      await gravarSetting(companyId, CHAVE_MSG_LACRADO, lida.mensagens.lacrado.slice(0, MAX_MENSAGEM));
    }
  }

  return {
    simulacao: simular,
    contagem,
    taxas: lida.taxas,
    regrasTroca: lida.regrasTroca,
    mensagens: lida.mensagens,
    linhas: lida.linhas
  };
};

/**
 * Preço de referência para um aparelho: seminovo para usado, lacrado para
 * novo. Casa por modelo+capacidade+cor; sem a cor, por modelo+capacidade.
 */
export const precoSugerido = async (
  companyId: number,
  condicao: string,
  model: any,
  capacity: any,
  color: any
): Promise<number | null> => {
  const kind = condicao === "novo" ? "lacrado" : "seminovo";
  const linhas = await DevicePrice.findAll({ where: { companyId, kind } });
  const comCor = chaveDoModelo(model, capacity, color);
  const semCor = chaveDoModelo(model, capacity);
  const achou =
    linhas.find(l => chaveDoModelo(l.model, l.capacity, l.color) === comCor) ||
    linhas.find(l => !l.color && chaveDoModelo(l.model, l.capacity) === semCor) ||
    linhas.find(l => chaveDoModelo(l.model, l.capacity) === semCor);
  return achou ? numero(achou.price) : null;
};

/** Valor na troca para um modelo (com ou sem capacidade na tabela). */
const valorNaTroca = (linhas: DevicePrice[], model: any, capacity: any) => {
  const comCap = chaveDoModelo(model, capacity);
  const soModelo = chaveDoModelo(model);
  const achou =
    linhas.find(l => chaveDoModelo(l.model, l.capacity) === comCap) ||
    linhas.find(l => !l.capacity && chaveDoModelo(l.model) === soModelo);
  return achou ? numero(achou.price) : null;
};

/** Quanto a tabela manda pagar por este modelo na troca. */
export const precoNaTroca = async (
  companyId: number,
  model: any,
  capacity: any
): Promise<number | null> => {
  const linhas = await DevicePrice.findAll({ where: { companyId, kind: "troca" } });
  return valorNaTroca(linhas, model, capacity);
};

/**
 * O que o agente de IA recebe (GET /api/aparelhos): só o que está
 * DISPONÍVEL, com preço e parcelamento, mais a tabela de troca.
 * Nunca o custo, o vendedor ou o IMEI.
 */
export const aparelhosParaAgente = async (
  companyId: number,
  filtro: { busca?: any; trocaModelo?: any; trocaCapacidade?: any }
) => {
  const [disponiveis, tabela, taxas, regras, msgSeminovo, msgLacrado] = await Promise.all([
    UsedDevice.findAll({
      where: { companyId, status: "disponivel" },
      order: [["number", "ASC"]],
      limit: 300
    }),
    DevicePrice.findAll({ where: { companyId }, order: [["position", "ASC"]] }),
    lerTaxas(companyId),
    lerSetting(companyId, CHAVE_REGRAS),
    lerSetting(companyId, CHAVE_MSG_SEMINOVO),
    lerSetting(companyId, CHAVE_MSG_LACRADO)
  ]);

  const referencia = (a: UsedDevice) => {
    const kind = a.condition === "novo" ? "lacrado" : "seminovo";
    const doTipo = tabela.filter(l => l.kind === kind);
    const comCor = chaveDoModelo(a.model, a.capacity, a.color);
    const semCor = chaveDoModelo(a.model, a.capacity);
    const l =
      doTipo.find(x => chaveDoModelo(x.model, x.capacity, x.color) === comCor) ||
      doTipo.find(x => chaveDoModelo(x.model, x.capacity) === semCor);
    return l ? numero(l.price) : null;
  };

  const termos = String(filtro.busca ?? "")
    .toLowerCase()
    .split(/\s+/)
    .map(t => t.replace(/iphone/g, "").replace(/gb$/, ""))
    .filter(Boolean);

  const lista = disponiveis
    .map(a => {
      const preco = a.askingPrice ? numero(a.askingPrice) : referencia(a);
      const parcelas = preco ? parcelamento(preco, taxas) : [];
      const modeloDaMensagem = a.condition === "novo" ? msgLacrado : msgSeminovo;
      const doze = parcelas.find(p => p.parcelas === 12);
      return {
        // Mensagem pronta da loja já preenchida: o agente a envia como está,
        // pelo marcador [[aparelho:<numero>]] (não redigita).
        mensagemPronta:
          modeloDaMensagem && preco
            ? mensagemPronta(modeloDaMensagem, {
                modelo: a.model,
                capacidade: a.capacity,
                cor: a.color,
                avista: preco,
                parcela12: doze ? doze.parcela : null
              })
            : null,
        numero: a.number,
        condicao: a.condition === "novo" ? "novo (lacrado)" : "seminovo",
        modelo: [a.brand && !/apple/i.test(a.brand) ? a.brand : null, a.model]
          .filter(Boolean)
          .join(" "),
        capacidade: a.capacity || null,
        cor: a.color || null,
        bateria: a.condition === "novo" ? null : a.batteryHealth ?? null,
        precoAVista: preco,
        parcelamento: parcelas,
        garantiaDias: a.warrantyPlanDays ?? null,
        garantia: a.warrantyNote || null,
        quantidade: 1
      };
    })
    .filter(a => {
      if (!termos.length) return true;
      const alvo = `${a.modelo} ${a.capacidade || ""} ${a.cor || ""} ${a.condicao}`
        .toLowerCase()
        .replace(/iphone/g, "");
      return termos.every(t => alvo.replace(/gb/g, "").includes(t));
    });

  // Unidades iguais (mesma condição, modelo, capacidade, cor, bateria e preço)
  // viram UMA linha com a quantidade: 5 iPhones 15 lacrados não são 5 ofertas.
  const porChave = new Map<string, (typeof lista)[number]>();
  for (const a of lista) {
    const chave = [a.condicao, a.modelo, a.capacidade, a.cor, a.bateria, a.precoAVista].join("|");
    const ja = porChave.get(chave);
    if (ja) ja.quantidade += 1;
    else porChave.set(chave, a);
  }
  const aparelhos = [...porChave.values()];

  const troca = tabela.filter(l => l.kind === "troca");
  const resposta: any = {
    aparelhos,
    total: aparelhos.length,
    tabelaDeTroca: troca.map(l => ({
      modelo: l.model,
      capacidade: l.capacity,
      valor: numero(l.price)
    })),
    regrasDaTroca: regras || "",
    taxasDoCartao: taxas
  };

  if (filtro.trocaModelo) {
    const partes = separarModelo(
      `${filtro.trocaModelo} ${filtro.trocaCapacidade || ""}`,
      true
    );
    resposta.valorNaTroca = partes
      ? valorNaTroca(troca, partes.model, partes.capacity)
      : null;
  }

  return resposta;
};

