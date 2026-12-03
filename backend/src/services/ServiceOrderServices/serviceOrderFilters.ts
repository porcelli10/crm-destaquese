import { Op, Sequelize, WhereOptions } from "sequelize";
import { STATUS_QUE_ENCERRAM } from "./serviceOrderStatus";
import { ehTipoDeOs } from "./tipoDaOs";
import { diaCivil } from "../../helpers/periodoDoRelatorio";

/*
 * Busca das O.S. por PALAVRAS (2026-11-30, Rapha Tech: "não conseguimos
 * pesquisar os equipamentos, sumiu uma máquina na loja").
 *
 * Antes a frase inteira tinha de caber num campo só: "canon 6d" não achava a
 * Canon 6D, porque "canon" está na marca e "6d" no modelo. Agora cada palavra
 * tem de aparecer em ALGUM campo (E entre as palavras, OU entre os campos), e
 * a comparação ignora acento e caixa — a migração do InforOS gravou "câmera",
 * "camera" e "CAMERA" no mesmo campo.
 */
const CAMPOS_DE_TEXTO = [
  "customerName",
  "customerPhone",
  "customerDocument",
  "customerEmail",
  "equipmentType",
  "brand",
  "model",
  "serialNumber",
  "color",
  "accessories",
  "reportedIssue",
  "partDescription"
];

const COM_ACENTO = "áàâãäéèêëíìîïóòôõöúùûüçñ";
const SEM_ACENTO = "aaaaaeeeeiiiiooooouuuucn";

/** Minúsculas e sem acento — o mesmo que o SQL faz com o campo. */
export const normalizarTermo = (texto: string): string =>
  String(texto || "")
    .toLowerCase()
    .split("")
    .map(c => {
      const i = COM_ACENTO.indexOf(c);
      return i >= 0 ? SEM_ACENTO[i] : c;
    })
    .join("");

/** As palavras da busca, já normalizadas. Pontuação solta não vira palavra. */
export const palavrasDaBusca = (busca: string): string[] =>
  normalizarTermo(busca)
    .split(/\s+/)
    .map(p => p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean)
    .slice(0, 8);

const campoNormalizado = (campo: string) =>
  Sequelize.fn(
    "translate",
    Sequelize.fn("lower", Sequelize.fn("coalesce", Sequelize.col(`ServiceOrder.${campo}`), "")),
    COM_ACENTO,
    SEM_ACENTO
  );

/** Uma palavra casa se aparece em qualquer campo — ou é o número da O.S. */
const condicaoDaPalavra = (palavra: string): any => {
  const termo = `%${palavra.replace(/[%_\\]/g, m => `\\${m}`)}%`;
  const alternativas: any[] = CAMPOS_DE_TEXTO.map(campo =>
    Sequelize.where(campoNormalizado(campo), { [Op.like]: termo })
  );
  // "OS 1079", "#1079", "1079": a palavra só de dígitos também é o número.
  if (/^\d{1,9}$/.test(palavra)) {
    alternativas.push({ number: Number(palavra) });
  }
  return { [Op.or]: alternativas };
};

/** Filtro de prazo pela previsão de entrega, em dias civis do Brasil. */
export type FiltroDePrazo = "vencido" | "hoje" | "amanha" | "semana" | "sem_prazo";

export const PRAZOS: FiltroDePrazo[] = ["vencido", "hoje", "amanha", "semana", "sem_prazo"];

/*
 * A previsão é gravada como meia-noite UTC do dia escolhido (input date) — ver
 * `painelTvDaOs`. Comparar por intervalo de instantes em UTC à meia-noite dá o
 * mesmo dia civil que a tela mostra.
 */
const meiaNoiteUtc = (dia: string): Date => new Date(`${dia}T00:00:00.000Z`);

const somarDias = (dia: string, n: number): string => {
  const d = meiaNoiteUtc(dia);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const condicaoDePrazo = (prazo: string, agora: number = Date.now()): any => {
  const hoje = diaCivil(agora);
  switch (prazo) {
    case "vencido":
      return { [Op.lt]: meiaNoiteUtc(hoje) };
    case "hoje":
      return { [Op.gte]: meiaNoiteUtc(hoje), [Op.lt]: meiaNoiteUtc(somarDias(hoje, 1)) };
    case "amanha":
      return {
        [Op.gte]: meiaNoiteUtc(somarDias(hoje, 1)),
        [Op.lt]: meiaNoiteUtc(somarDias(hoje, 2))
      };
    case "semana":
      return { [Op.gte]: meiaNoiteUtc(hoje), [Op.lt]: meiaNoiteUtc(somarDias(hoje, 7)) };
    case "sem_prazo":
      return { [Op.is]: null };
    default:
      return undefined;
  }
};

export interface FiltroDeOs {
  companyId: number;
  searchParam?: string;
  status?: string;
  contactId?: string | number;
  ticketId?: string | number;
  dateFrom?: string;
  dateTo?: string;
  /**
   * Só o que ainda não terminou — a régua é `STATUS_QUE_ENCERRAM`, a mesma da
   * automação e da lista de atendimentos. É como o painel ao lado da conversa
   * pergunta "este cliente tem O.S. em andamento?" sem reescrever a lista de
   * status no navegador.
   */
  emAndamento?: boolean | string;
  /** Só as O.S. marcadas como "aguardando peça" (`needsPart`). */
  aguardandoPeca?: boolean | string;
  /** "assistencia" | "pelicula". Vazio ou desconhecido = os dois tipos. */
  tipo?: string;
  /** Técnico da bancada (`technicianId`). "nenhum" = sem técnico. */
  tecnicoId?: string | number;
  /**
   * Prazo pela previsão de entrega (`PRAZOS`). Só O.S. em andamento: uma O.S.
   * entregue com a previsão no passado não está "vencida".
   */
  prazo?: string;
  /** Instante de referência do prazo (testes). */
  agora?: number;
}

/**
 * O filtro das O.S. tem UMA implementacao.
 *
 * A listagem e o quadro (Kanban de status) buscam o mesmo conjunto de ordens,
 * so que agrupado de jeitos diferentes. Duas construcoes do mesmo `where`
 * divergem com o tempo — e a divergencia aparece como "busquei 'iPhone' e a
 * lista achou 8, o quadro achou 6", que e pior do que nao ter busca no quadro.
 *
 * E a mesma regra ja documentada para o `buildWhere` dos Relatorios.
 */
export const buildServiceOrderWhere = ({
  companyId,
  searchParam,
  status,
  contactId,
  ticketId,
  dateFrom,
  dateTo,
  emAndamento,
  aguardandoPeca,
  tipo,
  tecnicoId,
  prazo,
  agora
}: FiltroDeOs): WhereOptions => {
  const where: any = { companyId };
  const e: any[] = [];

  // Só o "true" dito com todas as letras: a query string chega como texto, e
  // `Boolean("false")` é true.
  if (emAndamento === true || emAndamento === "true") {
    where.status = { [Op.notIn]: STATUS_QUE_ENCERRAM };
  }

  if (aguardandoPeca === true || aguardandoPeca === "true") {
    where.needsPart = true;
  }

  // Só valor conhecido entra: um "tipo=lixo" não pode virar lista vazia calada.
  if (ehTipoDeOs(tipo)) {
    where.kind = tipo;
  }

  if (status) {
    // Aceita "aberto,avaliacao" para filtrar por vários de uma vez.
    const statuses = String(status)
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);

    // "s:<id>" é uma situação da empresa (2026-12-03); o resto, etapa fixa.
    // A etapa fixa inclui as O.S. que estão numa situação equivalente a ela.
    const situacoes = statuses
      .filter(s => /^s:\d+$/.test(s))
      .map(s => Number(s.slice(2)));
    const etapas = statuses.filter(s => !s.startsWith("s:"));

    if (etapas.length && situacoes.length) {
      e.push({ [Op.or]: [{ status: { [Op.in]: etapas } }, { situationId: { [Op.in]: situacoes } }] });
    } else if (etapas.length) {
      where.status = { [Op.in]: etapas };
    } else if (situacoes.length) {
      where.situationId = { [Op.in]: situacoes };
    }
  }

  if (contactId) {
    where.contactId = contactId;
  }

  if (ticketId) {
    where.ticketId = ticketId;
  }

  if (dateFrom || dateTo) {
    const range: any = {};
    if (dateFrom) range[Op.gte] = new Date(`${dateFrom}T00:00:00`);
    if (dateTo) range[Op.lte] = new Date(`${dateTo}T23:59:59`);
    where.createdAt = range;
  }

  if (tecnicoId === "nenhum") {
    where.technicianId = null;
  } else if (tecnicoId && Number.isFinite(Number(tecnicoId))) {
    where.technicianId = Number(tecnicoId);
  }

  if (prazo && PRAZOS.includes(prazo as FiltroDePrazo)) {
    where.deliveryForecast = condicaoDePrazo(prazo, agora);
    // Prazo só conta para o que ainda está na loja. Um status explícito vence.
    if (!where.status) where.status = { [Op.notIn]: STATUS_QUE_ENCERRAM };
  }

  const palavras = searchParam ? palavrasDaBusca(searchParam) : [];
  palavras.forEach(p => e.push(condicaoDaPalavra(p)));
  if (e.length) where[Op.and] = e;

  return where;
};
