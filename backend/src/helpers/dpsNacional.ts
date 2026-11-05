/*
 * Monta o XML da DPS (Declaração de Prestação de Serviço) do padrão nacional
 * da NFS-e. Puro: entra a configuração da empresa e os dados da O.S., sai o
 * XML ainda SEM assinatura.
 *
 * ## O que está confirmado e o que não está
 *
 * O layout foi escrito a partir do leiaute da DPS (versão 1.00). Ele NÃO foi
 * validado contra o portal ainda: a primeira emissão em homologação é o
 * teste. Os pontos mais prováveis de rejeição estão marcados com "CONFERIR"
 * — quando o portal recusar, o motivo dele diz qual corrigir.
 */

export const VERSAO_DPS = "1.00";
export const VERSAO_APLICATIVO = "DestaqueSe-CRM-1.0";
export const NAMESPACE_NFSE = "http://www.sped.fazenda.gov.br/nfse";

const soDigitos = (v: any): string => String(v ?? "").replace(/\D/g, "");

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
 * mandaria "Z" e a hora três horas à frente.
 */
export const dataHoraBrasil = (instante: Date): string => {
  const br = new Date(instante.getTime() - 3 * 3600 * 1000);
  return `${br.toISOString().slice(0, 19)}-03:00`;
};

export const dataBrasil = (instante: Date): string =>
  dataHoraBrasil(instante).slice(0, 10);

/**
 * O Id do `infDPS`: "DPS" + município (7) + tipo de inscrição (1 = CPF,
 * 2 = CNPJ) + inscrição (14, com zeros à esquerda) + série (5) + número (15).
 * São 45 caracteres. CONFERIR no primeiro envio: é o identificador que o
 * portal usa para recusar DPS repetida.
 */
export const idDaDps = (
  codigoMunicipio: string,
  cnpj: string,
  serie: string | number,
  numero: number
): string =>
  `DPS${soDigitos(codigoMunicipio).padStart(7, "0")}2${soDigitos(cnpj).padStart(14, "0")}${soDigitos(serie).padStart(5, "0")}${String(numero).padStart(15, "0")}`;

export interface DadosDaDps {
  ambiente: "homologacao" | "producao";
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
    descricao: string;
    valor: number;
    desconto?: number;
    aliquotaIss?: number | null;
  };
}

export const montarDps = (d: DadosDaDps): { id: string; xml: string } => {
  const id = idDaDps(d.prestador.codigoMunicipio, d.prestador.cnpj, d.serie, d.numero);
  const tpAmb = d.ambiente === "producao" ? 1 : 2;

  const regTrib = [
    `<opSimpNac>${d.prestador.simplesNacional}</opSimpNac>`,
    d.prestador.simplesNacional === 3 && d.prestador.regimeApuracaoSN
      ? `<regApTribSN>${d.prestador.regimeApuracaoSN}</regApTribSN>`
      : "",
    `<regEspTrib>${d.prestador.regimeEspecial || 0}</regEspTrib>`
  ].join("");

  const prest = [
    `<CNPJ>${soDigitos(d.prestador.cnpj)}</CNPJ>`,
    d.prestador.inscricaoMunicipal ? `<IM>${t(d.prestador.inscricaoMunicipal, 15)}</IM>` : "",
    `<regTrib>${regTrib}</regTrib>`
  ].join("");

  // Tomador: vai só quando há documento. Sem ele, o bloco inteiro fica de
  // fora (o tomador pessoa física pode ser omitido — cada município decide).
  let toma = "";
  const doc = soDigitos(d.tomador.documento);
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
  const cServ =
    `<cServ><cTribNac>${soDigitos(d.servico.codigoTributacaoNacional)}</cTribNac>` +
    (d.servico.codigoTributacaoMunicipal
      ? `<cTribMun>${soDigitos(d.servico.codigoTributacaoMunicipal)}</cTribMun>`
      : "") +
    `<xDescServ>${t(d.servico.descricao, 2000)}</xDescServ></cServ>`;

  // CONFERIR: alíquota. Vai só quando configurada e a empresa não é MEI;
  // para Simples ME/EPP o contador diz se o município quer o campo.
  const pAliq =
    d.servico.aliquotaIss && d.servico.aliquotaIss > 0 && d.prestador.simplesNacional !== 2
      ? `<pAliq>${dinheiro(d.servico.aliquotaIss)}</pAliq>`
      : "";

  const valores =
    `<valores><vServPrest><vServ>${dinheiro(d.servico.valor)}</vServ></vServPrest>` +
    (desconto > 0
      ? `<vDescCondIncond><vDescIncond>${dinheiro(desconto)}</vDescIncond></vDescCondIncond>`
      : "") +
    `<trib><tribMun><tribISSQN>1</tribISSQN>${pAliq}<tpRetISSQN>1</tpRetISSQN></tribMun>` +
    // CONFERIR: "não informar o total de tributos" (indTotTrib = 0).
    `<totTrib><indTotTrib>0</indTotTrib></totTrib></trib></valores>`;

  const xml =
    `<DPS xmlns="${NAMESPACE_NFSE}" versao="${VERSAO_DPS}">` +
    `<infDPS Id="${id}">` +
    `<tpAmb>${tpAmb}</tpAmb>` +
    `<dhEmi>${dataHoraBrasil(d.emitidaEm)}</dhEmi>` +
    `<verAplic>${VERSAO_APLICATIVO}</verAplic>` +
    `<serie>${soDigitos(d.serie)}</serie>` +
    `<nDPS>${d.numero}</nDPS>` +
    `<dCompet>${dataBrasil(d.emitidaEm)}</dCompet>` +
    `<tpEmit>1</tpEmit>` +
    `<cLocEmi>${soDigitos(d.prestador.codigoMunicipio)}</cLocEmi>` +
    `<prest>${prest}</prest>` +
    toma +
    `<serv><locPrest><cLocPrestacao>${soDigitos(d.prestador.codigoMunicipio)}</cLocPrestacao></locPrest>${cServ}</serv>` +
    valores +
    `</infDPS></DPS>`;

  return { id, xml };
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
