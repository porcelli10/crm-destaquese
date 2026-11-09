/*
 * Monta o XML da DPS (Declaração de Prestação de Serviço) do padrão nacional
 * da NFS-e. Puro: entra a configuração da empresa e os dados da O.S., sai o
 * XML ainda SEM assinatura.
 *
 * ## Dois leiautes, e quem decide é a data e o ambiente (2026-11-09)
 *
 * | leiaute | versao | onde vale |
 * |---|---|---|
 * | `nt004` | 1.00 | produção até 30/11/2026 |
 * | `nt009` | 1.01 | produção restrita desde 20/10/2026; produção a partir de 01/12/2026 |
 *
 * Conferido contra os XSD oficiais (pacote de 09/02/2026 para o 1.00, e o de
 * 20/10/2026 da NT 009 para o 1.01) — o teste valida o XML gerado contra os
 * dois. O que muda entre eles, no pedaço que o CRM usa:
 *
 * - `finNFSe` (0 = regular) entra no `infDPS`, logo depois de `tpEmit`;
 * - em `cServ`, o `cNBS` vem ANTES de `xDescServ` (no 1.00 vem depois);
 * - em `tribMun`, `tpRetISSQN` vem ANTES de `pAliq` (no 1.00 é o contrário);
 * - o grupo `IBSCBS` (reforma tributária) só existe no 1.01.
 *
 * Errar a ordem não dá erro "de campo": o portal recusa a DPS inteira pelo
 * schema. É por isso que as duas ordens estão escritas aqui, e não deduzidas.
 */

export type LeiauteDps = "nt004" | "nt009";

export const VERSAO_POR_LEIAUTE: Record<LeiauteDps, string> = {
  nt004: "1.00",
  nt009: "1.01"
};

/** @deprecated use `VERSAO_POR_LEIAUTE` — mantido para quem importava a constante. */
export const VERSAO_DPS = VERSAO_POR_LEIAUTE.nt004;
export const VERSAO_APLICATIVO = "DestaqueSe-CRM-1.1";
export const NAMESPACE_NFSE = "http://www.sped.fazenda.gov.br/nfse";

/**
 * Data em que a produção passa ao leiaute da NT 009. Trocável por variável de
 * ambiente porque é o tipo de data que o governo adia.
 */
export const NT009_PRODUCAO_DESDE = new Date(
  process.env.NFSE_NT009_PRODUCAO_DESDE || "2026-12-01T00:00:00-03:00"
);

/**
 * Qual leiaute usar. A produção restrita (homologação) já roda a NT 009 desde
 * 20/10/2026 e recusa o 1.00 sem `finNFSe`; a produção só a partir de 01/12.
 */
export const leiauteDaDps = (
  ambiente: "homologacao" | "producao",
  agora: Date = new Date()
): LeiauteDps => {
  if (ambiente === "homologacao") return "nt009";
  return agora.getTime() >= NT009_PRODUCAO_DESDE.getTime() ? "nt009" : "nt004";
};

const soDigitos = (v: any): string => String(v ?? "").replace(/\D/g, "");

/**
 * CNPJ: só letras maiúsculas e dígitos. O CNPJ alfanumérico existe desde
 * julho/2026 e o schema aceita `[0-9A-Z]{14}`; tirar "tudo que não é dígito"
 * apagaria as letras e mandaria outro CNPJ.
 */
export const limparCnpj = (v: any): string =>
  String(v ?? "")
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "");

/** Escapa texto para dentro de um elemento XML. */
export const escaparXml = (v: any): string =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    // Controles fora do XML 1.0 (exceto tab, LF, CR) derrubariam o parser.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

/** Texto limpo, cortado no tamanho máximo do campo. */
const t = (v: any, max: number): string =>
  escaparXml(String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max));

const dinheiro = (n: number): string => (Math.round(n * 100) / 100).toFixed(2);

/**
 * Data e hora no fuso de Brasília, no formato do leiaute:
 * `2026-11-05T14:30:00-03:00`. O container roda em UTC; usar `toISOString()`
 * mandaria "Z", que o schema NÃO aceita (ele exige o offset).
 */
export const dataHoraBrasil = (instante: Date): string => {
  const br = new Date(instante.getTime() - 3 * 3600 * 1000);
  return `${br.toISOString().slice(0, 19)}-03:00`;
};

export const dataBrasil = (instante: Date): string =>
  dataHoraBrasil(instante).slice(0, 10);

/**
 * O Id do `infDPS`: "DPS" + município (7) + tipo de inscrição (1 = CPF,
 * 2 = CNPJ) + inscrição (14) + série (5) + número (15) = 45 caracteres.
 * Conferido contra o pattern do XSD: `DPS[0-9]{7}(1[0-9]{14}|2[0-9A-Z]{14})[0-9]{20}`.
 */
export const idDaDps = (
  codigoMunicipio: string,
  cnpj: string,
  serie: string | number,
  numero: number
): string =>
  `DPS${soDigitos(codigoMunicipio).padStart(7, "0")}2${limparCnpj(cnpj).padStart(14, "0")}${soDigitos(serie).padStart(5, "0")}${String(numero).padStart(15, "0")}`;

/** tribISSQN: 1 tributável, 2 imunidade, 3 exportação, 4 não incidência. */
export type TributacaoIss = 1 | 2 | 3 | 4;

export interface IbsCbsDaDps {
  /** CST do IBS/CBS, 3 dígitos. */
  cst: string;
  /** Classificação tributária do IBS/CBS, 6 dígitos. */
  classTrib: string;
  /** Código indicador da operação (Anexo VII da NT 009), 6 dígitos. */
  indOp?: string | null;
}

export interface DadosDaDps {
  ambiente: "homologacao" | "producao";
  /** Ausente = decide por `leiauteDaDps(ambiente, emitidaEm)`. */
  leiaute?: LeiauteDps;
  emitidaEm: Date;
  serie: string;
  numero: number;
  prestador: {
    cnpj: string;
    inscricaoMunicipal?: string | null;
    codigoMunicipio: string;
    simplesNacional: number;
    regimeApuracaoSN?: number | null;
    regimeEspecial: number;
  };
  tomador: {
    documento?: string | null; // só dígitos, 11 ou 14
    nome: string;
    email?: string | null;
    telefone?: string | null;
    endereco?: {
      cep: string;
      codigoMunicipio: string;
      rua: string;
      numero: string;
      complemento?: string | null;
      bairro: string;
    } | null;
  };
  servico: {
    codigoTributacaoNacional: string;
    codigoTributacaoMunicipal?: string | null;
    codigoNbs?: string | null;
    descricao: string;
    valor: number;
    desconto?: number;
    aliquotaIss?: number | null;
  };
  tributos?: {
    /** Padrão 1 (operação tributável). */
    tributacaoIss?: TributacaoIss;
    /** Tipo de imunidade (0 a 5) — só com tributacaoIss = 2. */
    tipoImunidade?: number | null;
    /** ISS retido pelo tomador. Só vale com tomador identificado. */
    issRetidoPeloTomador?: boolean;
    /**
     * Percentual aproximado dos tributos do Simples Nacional (Lei 12.741,
     * `pTotTribSN`). Ausente = `indTotTrib = 0` (Decreto 8.264/2014).
     */
    percentualTributosSN?: number | null;
    /** Grupo IBS/CBS. Só entra no leiaute da NT 009. */
    ibsCbs?: IbsCbsDaDps | null;
  };
}

/** `TSDec1V2` do schema: um dígito inteiro e duas casas (a alíquota do ISS). */
const aliquotaValida = (n: number) => n > 0 && n < 10;

export const montarDps = (
  d: DadosDaDps
): { id: string; xml: string; leiaute: LeiauteDps } => {
  const leiaute = d.leiaute || leiauteDaDps(d.ambiente, d.emitidaEm);
  const nt009 = leiaute === "nt009";
  const id = idDaDps(d.prestador.codigoMunicipio, d.prestador.cnpj, d.serie, d.numero);
  const tpAmb = d.ambiente === "producao" ? 1 : 2;
  const trib = d.tributos || {};

  const regTrib = [
    `<opSimpNac>${d.prestador.simplesNacional}</opSimpNac>`,
    d.prestador.simplesNacional === 3 && d.prestador.regimeApuracaoSN
      ? `<regApTribSN>${d.prestador.regimeApuracaoSN}</regApTribSN>`
      : "",
    `<regEspTrib>${d.prestador.regimeEspecial || 0}</regEspTrib>`
  ].join("");

  const prest = [
    `<CNPJ>${limparCnpj(d.prestador.cnpj)}</CNPJ>`,
    d.prestador.inscricaoMunicipal ? `<IM>${t(d.prestador.inscricaoMunicipal, 15)}</IM>` : "",
    `<regTrib>${regTrib}</regTrib>`
  ].join("");

  // Tomador: vai só quando há documento. Sem ele, o bloco inteiro fica de
  // fora (o tomador pessoa física pode ser omitido — cada município decide).
  let toma = "";
  const doc = soDigitos(d.tomador.documento);
  const tomadorPj = doc.length === 14;
  if (doc.length === 11 || doc.length === 14) {
    const e = d.tomador.endereco;
    const end = e
      ? `<end><endNac><cMun>${soDigitos(e.codigoMunicipio)}</cMun><CEP>${soDigitos(e.cep)}</CEP></endNac>` +
        `<xLgr>${t(e.rua, 255)}</xLgr><nro>${t(e.numero, 60)}</nro>` +
        (e.complemento ? `<xCpl>${t(e.complemento, 156)}</xCpl>` : "") +
        `<xBairro>${t(e.bairro, 60)}</xBairro></end>`
      : "";
    const fone = soDigitos(d.tomador.telefone);
    toma =
      `<toma>${doc.length === 11 ? `<CPF>${doc}</CPF>` : `<CNPJ>${doc}</CNPJ>`}` +
      `<xNome>${t(d.tomador.nome, 300)}</xNome>${end}` +
      (fone.length >= 6 && fone.length <= 20 ? `<fone>${fone}</fone>` : "") +
      (d.tomador.email ? `<email>${t(d.tomador.email, 80)}</email>` : "") +
      `</toma>`;
  }

  const desconto = Math.min(Math.max(d.servico.desconto || 0, 0), d.servico.valor);

  const nbs = soDigitos(d.servico.codigoNbs);
  const cNbs = nbs.length === 9 ? `<cNBS>${nbs}</cNBS>` : "";
  const cTribMun = d.servico.codigoTributacaoMunicipal
    ? `<cTribMun>${soDigitos(d.servico.codigoTributacaoMunicipal).padStart(3, "0")}</cTribMun>`
    : "";
  const xDesc = `<xDescServ>${t(d.servico.descricao, 2000)}</xDescServ>`;
  const cServ =
    `<cServ><cTribNac>${soDigitos(d.servico.codigoTributacaoNacional)}</cTribNac>${cTribMun}` +
    (nt009 ? `${cNbs}${xDesc}` : `${xDesc}${cNbs}`) +
    `</cServ>`;

  // ISS. Imune/não incidência não têm alíquota; MEI recolhe o ISS em valor
  // fixo no DAS e também não informa.
  const tributacao: TributacaoIss = trib.tributacaoIss || 1;
  const imunidade =
    tributacao === 2 && trib.tipoImunidade !== null && trib.tipoImunidade !== undefined
      ? `<tpImunidade>${trib.tipoImunidade}</tpImunidade>`
      : "";
  const pAliq =
    tributacao === 1 &&
    d.servico.aliquotaIss &&
    aliquotaValida(d.servico.aliquotaIss) &&
    d.prestador.simplesNacional !== 2
      ? `<pAliq>${dinheiro(d.servico.aliquotaIss)}</pAliq>`
      : "";
  // Retido pelo tomador só faz sentido com o tomador identificado como empresa.
  const tpRet = `<tpRetISSQN>${trib.issRetidoPeloTomador && tomadorPj && tributacao === 1 ? 2 : 1}</tpRetISSQN>`;
  const tribMun = nt009
    ? `<tribMun><tribISSQN>${tributacao}</tribISSQN>${imunidade}${tpRet}${pAliq}</tribMun>`
    : `<tribMun><tribISSQN>${tributacao}</tribISSQN>${imunidade}${pAliq}${tpRet}</tribMun>`;

  // Lei 12.741: o Simples informa o percentual aproximado; sem ele, a opção
  // de não informar (indTotTrib = 0, Decreto 8.264/2014). `TSDec2V2`: até
  // dois dígitos inteiros.
  const pSN = Number(trib.percentualTributosSN);
  const totTrib =
    d.prestador.simplesNacional !== 1 && Number.isFinite(pSN) && pSN > 0 && pSN < 100
      ? `<totTrib><pTotTribSN>${dinheiro(pSN)}</pTotTribSN></totTrib>`
      : `<totTrib><indTotTrib>0</indTotTrib></totTrib>`;

  const valores =
    `<valores><vServPrest><vServ>${dinheiro(d.servico.valor)}</vServ></vServPrest>` +
    (desconto > 0
      ? `<vDescCondIncond><vDescIncond>${dinheiro(desconto)}</vDescIncond></vDescCondIncond>`
      : "") +
    `<trib>${tribMun}${totTrib}</trib></valores>`;

  // IBS/CBS (reforma tributária). Só no 1.01, e só quando a empresa
  // configurou CST e classificação — os dois são obrigatórios dentro do
  // grupo, e inventá-los seria declarar uma tributação que ninguém conferiu.
  const ibs = trib.ibsCbs;
  const cst = soDigitos(ibs?.cst);
  const classTrib = soDigitos(ibs?.classTrib);
  const indOp = soDigitos(ibs?.indOp);
  let ibsCbs = "";
  if (nt009 && cst.length === 3 && classTrib.length === 6) {
    // indFinal (art. 57 da LC 214): uso ou consumo pessoal. Pessoa física, ou
    // tomador não identificado, é consumo final; empresa, não.
    const indFinal = tomadorPj ? 0 : 1;
    ibsCbs =
      `<IBSCBS><indFinal>${indFinal}</indFinal>` +
      (indOp.length === 6 ? `<cIndOp>${indOp}</cIndOp>` : "") +
      `<indDest>0</indDest>` +
      `<valores><trib><CST>${cst}</CST><cClassTrib>${classTrib}</cClassTrib></trib></valores>` +
      `</IBSCBS>`;
  }

  const xml =
    `<DPS xmlns="${NAMESPACE_NFSE}" versao="${VERSAO_POR_LEIAUTE[leiaute]}">` +
    `<infDPS Id="${id}">` +
    `<tpAmb>${tpAmb}</tpAmb>` +
    `<dhEmi>${dataHoraBrasil(d.emitidaEm)}</dhEmi>` +
    `<verAplic>${VERSAO_APLICATIVO}</verAplic>` +
    `<serie>${soDigitos(d.serie)}</serie>` +
    `<nDPS>${d.numero}</nDPS>` +
    `<dCompet>${dataBrasil(d.emitidaEm)}</dCompet>` +
    `<tpEmit>1</tpEmit>` +
    (nt009 ? `<finNFSe>0</finNFSe>` : "") +
    `<cLocEmi>${soDigitos(d.prestador.codigoMunicipio)}</cLocEmi>` +
    `<prest>${prest}</prest>` +
    toma +
    `<serv><locPrest><cLocPrestacao>${soDigitos(d.prestador.codigoMunicipio)}</cLocPrestacao></locPrest>${cServ}</serv>` +
    valores +
    ibsCbs +
    `</infDPS></DPS>`;

  return { id, xml, leiaute };
};

/**
 * Desconto da O.S. que cabe ao serviço: proporcional à fatia do serviço no
 * total. CONFERIR com o contador — a alternativa é abater tudo do serviço.
 */
export const descontoDoServico = (
  desconto: number,
  servicos: number,
  pecas: number
): number => {
  const total = servicos + pecas;
  if (!desconto || desconto <= 0 || total <= 0) return 0;
  return Math.round(((desconto * servicos) / total) * 100) / 100;
};
