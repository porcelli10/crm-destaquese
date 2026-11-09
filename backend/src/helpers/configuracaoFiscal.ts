import { normalizarNomeDeTemplate } from "./templateDaNota";

/*
 * Regras da configuração fiscal (NFS-e, padrão nacional). Puras: sem banco,
 * sem rede — o serviço só grava o que passou por aqui.
 *
 * Os códigos são os do layout da DPS (opSimpNac, regApTribSN, regEspTrib).
 * O rótulo é o que a tela mostra; o `codigo` é o que vai no XML.
 */

export interface Opcao {
  codigo: number;
  rotulo: string;
  ajuda?: string;
}

export const OPCOES_SIMPLES_NACIONAL: Opcao[] = [
  { codigo: 1, rotulo: "Não optante pelo Simples Nacional" },
  { codigo: 2, rotulo: "Optante — Microempreendedor Individual (MEI)" },
  { codigo: 3, rotulo: "Optante — Microempresa ou Empresa de Pequeno Porte (ME/EPP)" }
];

export const OPCOES_REGIME_APURACAO_SN: Opcao[] = [
  {
    codigo: 1,
    rotulo:
      "Regime de apuração dos tributos federais e municipal pelo Simples Nacional",
    ajuda: "O caso mais comum."
  },
  {
    codigo: 2,
    rotulo:
      "Regime de apuração dos tributos federais pelo Simples Nacional e o ISSQN por fora do Simples Nacional conforme respectiva legislação municipal do tributo",
    ajuda: "Quando a empresa ultrapassou o sublimite do ISS."
  },
  {
    codigo: 3,
    rotulo:
      "Regime de apuração dos tributos federais e municipal por fora do Simples Nacional conforme respectivas legislações federal e municipal de cada tributo"
  }
];

export const OPCOES_REGIME_ESPECIAL: Opcao[] = [
  { codigo: 0, rotulo: "Nenhum", ajuda: "O caso de quase toda assistência técnica." },
  { codigo: 1, rotulo: "Ato Cooperado (Cooperativa)" },
  { codigo: 2, rotulo: "Estimativa" },
  { codigo: 3, rotulo: "Microempresa Municipal" },
  { codigo: 4, rotulo: "Notário ou Registrador" },
  { codigo: 5, rotulo: "Profissional Autônomo" },
  { codigo: 6, rotulo: "Sociedade de Profissionais" }
];

/** tribISSQN. A exportação (3) fica de fora: exige o país do resultado. */
export const OPCOES_TRIBUTACAO_ISS: Opcao[] = [
  { codigo: 1, rotulo: "Operação tributável", ajuda: "O caso de quase toda assistência técnica." },
  { codigo: 2, rotulo: "Imunidade" },
  { codigo: 4, rotulo: "Não incidência" }
];

export const OPCOES_TIPO_IMUNIDADE: Opcao[] = [
  { codigo: 0, rotulo: "Imunidade (tipo não informado)" },
  { codigo: 1, rotulo: "Patrimônio, renda ou serviços, uns dos outros (CF art. 150, VI, a)" },
  { codigo: 2, rotulo: "Templos de qualquer culto (CF art. 150, VI, b)" },
  { codigo: 3, rotulo: "Partidos, sindicatos, educação e assistência social sem fins lucrativos (CF art. 150, VI, c)" },
  { codigo: 4, rotulo: "Livros, jornais, periódicos e o papel (CF art. 150, VI, d)" },
  { codigo: 5, rotulo: "Fonogramas e videofonogramas musicais brasileiros (CF art. 150, VI, e)" }
];

export const AMBIENTES = ["homologacao", "producao"];

const soDigitos = (v: any): string => String(v ?? "").replace(/\D/g, "");

const vazio = (v: any): boolean =>
  v === undefined || v === null || String(v).trim() === "";

/** CNPJ só com dígitos e letras maiúsculas (o alfanumérico existe desde 07/2026). */
export const limparCnpjAlfanumerico = (v: any): string =>
  String(v ?? "")
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "");

/**
 * Dígito verificador do CNPJ, numérico ou alfanumérico. No alfanumérico cada
 * caractere vale o código ASCII menos 48 ("0" = 0, "A" = 17); os dois dígitos
 * verificadores continuam numéricos. Recusa os de caractere repetido.
 */
export const cnpjValido = (valor: any): boolean => {
  const c = limparCnpjAlfanumerico(valor);
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(c) || /^(.)\1+$/.test(c)) return false;
  const dv = (base: string, pesos: number[]) => {
    const soma = base
      .split("")
      .reduce((acc, d, i) => acc + (d.charCodeAt(0) - 48) * pesos[i], 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const p2 = [6, ...p1];
  const d1 = dv(c.slice(0, 12), p1);
  const d2 = dv(c.slice(0, 12) + d1, p2);
  return c.endsWith(`${d1}${d2}`);
};

export interface EntradaFiscal {
  ambiente?: any;
  cnpj?: any;
  inscricaoMunicipal?: any;
  codigoMunicipio?: any;
  simplesNacional?: any;
  regimeApuracaoSN?: any;
  regimeEspecial?: any;
  serieDps?: any;
  proximoNumeroDps?: any;
  codigoServico?: any;
  codigoServicoMunicipal?: any;
  descricaoServico?: any;
  aliquotaIss?: any;
  permitirAtendentes?: any;
  templateNotaNome?: any;
  templateNotaIdioma?: any;
  tributacaoIss?: any;
  tipoImunidade?: any;
  issRetidoPeloTomador?: any;
  codigoNbs?: any;
  percentualTributosSN?: any;
  ibsCbsCst?: any;
  ibsCbsClassTrib?: any;
  ibsCbsIndOp?: any;
}

const sim = (v: any) => [true, "true", 1, "1", "enabled"].includes(v);

/** Campo de N dígitos exatos, ou vazio (limpa). `undefined` = erro, já anotado. */
const codigoDeDigitos = (
  entrada: any,
  tamanho: number,
  rotulo: string,
  erros: string[]
): string | null | undefined => {
  if (vazio(entrada)) return null;
  const c = soDigitos(entrada);
  if (c.length !== tamanho) {
    erros.push(`${rotulo} tem ${tamanho} dígitos.`);
    return undefined;
  }
  return c;
};

/**
 * Normaliza e valida o que veio da tela. Devolve TODOS os erros de uma vez —
 * senão a pessoa salva quatro vezes para achar os quatro.
 *
 * Campo AUSENTE (`undefined`) não entra no resultado: não mexe no gravado.
 * Campo vazio vira nulo (limpa).
 */
export const validarConfiguracaoFiscal = (
  entrada: EntradaFiscal
): { valores: Record<string, any>; erros: string[] } => {
  const valores: Record<string, any> = {};
  const erros: string[] = [];
  const tem = (campo: keyof EntradaFiscal) => entrada[campo] !== undefined;

  if (tem("ambiente")) {
    if (!AMBIENTES.includes(String(entrada.ambiente))) {
      erros.push("Ambiente inválido: use homologação ou produção.");
    } else valores.ambiente = String(entrada.ambiente);
  }

  if (tem("cnpj")) {
    if (vazio(entrada.cnpj)) valores.cnpj = null;
    else if (!cnpjValido(entrada.cnpj)) erros.push("CNPJ inválido.");
    else valores.cnpj = limparCnpjAlfanumerico(entrada.cnpj);
  }

  if (tem("inscricaoMunicipal")) {
    valores.inscricaoMunicipal = vazio(entrada.inscricaoMunicipal)
      ? null
      : String(entrada.inscricaoMunicipal).trim();
  }

  if (tem("codigoMunicipio")) {
    const c = soDigitos(entrada.codigoMunicipio);
    if (vazio(entrada.codigoMunicipio)) valores.codigoMunicipio = null;
    else if (c.length !== 7) {
      erros.push("O código IBGE do município tem 7 dígitos.");
    } else valores.codigoMunicipio = c;
  }

  if (tem("simplesNacional")) {
    if (vazio(entrada.simplesNacional)) valores.simplesNacional = null;
    else {
      const n = Number(entrada.simplesNacional);
      if (!OPCOES_SIMPLES_NACIONAL.some(o => o.codigo === n)) {
        erros.push("Situação no Simples Nacional inválida.");
      } else valores.simplesNacional = n;
    }
  }

  if (tem("regimeApuracaoSN")) {
    if (vazio(entrada.regimeApuracaoSN)) valores.regimeApuracaoSN = null;
    else {
      const n = Number(entrada.regimeApuracaoSN);
      if (!OPCOES_REGIME_APURACAO_SN.some(o => o.codigo === n)) {
        erros.push("Regime de apuração inválido.");
      } else valores.regimeApuracaoSN = n;
    }
  }

  /*
   * O regime de apuração só existe para ME/EPP (opSimpNac = 3). Para não
   * optante e MEI ele não vai no XML; guardá-lo deixaria um valor escondido
   * que volta a valer se alguém mudar a situação no Simples depois.
   */
  if (valores.simplesNacional !== undefined && valores.simplesNacional !== 3) {
    valores.regimeApuracaoSN = null;
  }

  if (tem("regimeEspecial")) {
    const n = vazio(entrada.regimeEspecial) ? 0 : Number(entrada.regimeEspecial);
    if (!OPCOES_REGIME_ESPECIAL.some(o => o.codigo === n)) {
      erros.push("Regime especial de tributação inválido.");
    } else valores.regimeEspecial = n;
  }

  if (tem("serieDps")) {
    const s = soDigitos(entrada.serieDps);
    if (!s || s.length > 5) erros.push("A série tem de 1 a 5 dígitos.");
    else valores.serieDps = String(Number(s));
  }

  if (tem("proximoNumeroDps")) {
    const s = String(entrada.proximoNumeroDps ?? "").trim();
    if (!/^\d{1,15}$/.test(s) || Number(s) < 1) {
      erros.push("O próximo número da DPS é um inteiro a partir de 1.");
    } else valores.proximoNumeroDps = Number(s);
  }

  if (tem("codigoServico")) {
    const c = soDigitos(entrada.codigoServico);
    if (vazio(entrada.codigoServico)) valores.codigoServico = null;
    else if (c.length !== 6) {
      erros.push(
        "O código de tributação nacional tem 6 dígitos (item, subitem e desdobramento da LC 116)."
      );
    } else valores.codigoServico = c;
  }

  if (tem("codigoServicoMunicipal")) {
    const c = soDigitos(entrada.codigoServicoMunicipal);
    if (vazio(entrada.codigoServicoMunicipal)) valores.codigoServicoMunicipal = null;
    else if (c.length > 3) {
      erros.push("O código de tributação municipal tem até 3 dígitos.");
    } else valores.codigoServicoMunicipal = c;
  }

  if (tem("descricaoServico")) {
    valores.descricaoServico = vazio(entrada.descricaoServico)
      ? null
      : String(entrada.descricaoServico).trim().slice(0, 2000);
  }

  if (tem("aliquotaIss")) {
    if (vazio(entrada.aliquotaIss)) valores.aliquotaIss = null;
    else {
      const n = Number(String(entrada.aliquotaIss).replace(",", "."));
      // A LC 116 fixa o ISS entre 2% e 5%; 0 vale para quem o município isenta.
      if (!Number.isFinite(n) || n < 0 || n > 5) {
        erros.push("A alíquota do ISS fica entre 0% e 5%.");
      } else valores.aliquotaIss = Math.round(n * 100) / 100;
    }
  }

  if (tem("permitirAtendentes")) {
    // Lista do que é "sim": `Boolean("false")` é true, e a string ligaria a
    // permissão justamente ao tentar desligá-la.
    valores.permitirAtendentes = sim(entrada.permitirAtendentes);
  }

  if (tem("tributacaoIss")) {
    const n = vazio(entrada.tributacaoIss) ? 1 : Number(entrada.tributacaoIss);
    if (!OPCOES_TRIBUTACAO_ISS.some(o => o.codigo === n)) {
      erros.push("Tributação do ISS inválida.");
    } else valores.tributacaoIss = n;
  }

  if (tem("tipoImunidade")) {
    if (vazio(entrada.tipoImunidade)) valores.tipoImunidade = null;
    else {
      const n = Number(entrada.tipoImunidade);
      if (!OPCOES_TIPO_IMUNIDADE.some(o => o.codigo === n)) {
        erros.push("Tipo de imunidade inválido.");
      } else valores.tipoImunidade = n;
    }
  }
  // O tipo de imunidade só existe com imunidade; guardado com outra
  // tributação, voltaria a valer calado se alguém mudasse a opção depois.
  if (valores.tributacaoIss !== undefined && valores.tributacaoIss !== 2) {
    valores.tipoImunidade = null;
  }

  if (tem("issRetidoPeloTomador")) {
    valores.issRetidoPeloTomador = sim(entrada.issRetidoPeloTomador);
  }

  if (tem("codigoNbs")) {
    const v = codigoDeDigitos(entrada.codigoNbs, 9, "O código NBS", erros);
    if (v !== undefined) valores.codigoNbs = v;
  }

  if (tem("percentualTributosSN")) {
    if (vazio(entrada.percentualTributosSN)) valores.percentualTributosSN = null;
    else {
      const n = Number(String(entrada.percentualTributosSN).replace(",", "."));
      if (!Number.isFinite(n) || n <= 0 || n >= 100) {
        erros.push("O percentual aproximado dos tributos fica entre 0% e 99,99%.");
      } else valores.percentualTributosSN = Math.round(n * 100) / 100;
    }
  }

  if (tem("ibsCbsCst")) {
    const v = codigoDeDigitos(entrada.ibsCbsCst, 3, "O CST do IBS/CBS", erros);
    if (v !== undefined) valores.ibsCbsCst = v;
  }
  if (tem("ibsCbsClassTrib")) {
    const v = codigoDeDigitos(
      entrada.ibsCbsClassTrib,
      6,
      "A classificação tributária do IBS/CBS",
      erros
    );
    if (v !== undefined) valores.ibsCbsClassTrib = v;
  }
  if (tem("ibsCbsIndOp")) {
    const v = codigoDeDigitos(entrada.ibsCbsIndOp, 6, "O indicador de operação", erros);
    if (v !== undefined) valores.ibsCbsIndOp = v;
  }

  if (tem("templateNotaNome")) {
    valores.templateNotaNome = normalizarNomeDeTemplate(entrada.templateNotaNome) || null;
  }

  if (tem("templateNotaIdioma")) {
    const idioma = String(entrada.templateNotaIdioma ?? "").trim();
    if (idioma && !/^[a-z]{2}(_[A-Z]{2})?$/.test(idioma)) {
      erros.push("Idioma do template inválido (ex.: pt_BR).");
    } else valores.templateNotaIdioma = idioma || "pt_BR";
  }

  return { valores, erros };
};

/**
 * O que ainda falta para emitir. A tela mostra a lista; a Fase 3 recusa a
 * emissão enquanto ela não estiver vazia.
 */
export const camposFaltando = (cfg: Record<string, any>): string[] => {
  const falta: string[] = [];
  if (!cfg.cnpj) falta.push("CNPJ");
  if (!cfg.inscricaoMunicipal) falta.push("Inscrição municipal");
  if (!cfg.codigoMunicipio) falta.push("Código IBGE do município");
  if (!cfg.simplesNacional) falta.push("Situação no Simples Nacional");
  if (cfg.simplesNacional === 3 && !cfg.regimeApuracaoSN) {
    falta.push("Regime de apuração do Simples Nacional");
  }
  if (!cfg.codigoServico) falta.push("Código de tributação nacional do serviço");
  // Meio grupo de IBS/CBS não vai no XML (os dois são obrigatórios nele), e
  // a empresa acharia que está informando a reforma sem estar.
  if (Boolean(cfg.ibsCbsCst) !== Boolean(cfg.ibsCbsClassTrib)) {
    falta.push("CST e classificação tributária do IBS/CBS (preencha os dois ou nenhum)");
  }
  if (!cfg.temCertificado) falta.push("Certificado digital A1");
  return falta;
};

/** Avisos sobre o certificado: vencido, vencendo, CNPJ diferente. */
export const avisosDoCertificado = (
  cert: { cnpj?: string | null; validoAte?: Date | string | null } | null,
  cnpjDaEmpresa: string | null | undefined,
  agora: Date = new Date()
): string[] => {
  if (!cert) return [];
  const avisos: string[] = [];
  if (cert.validoAte) {
    const ate = new Date(cert.validoAte);
    const dias = Math.floor((ate.getTime() - agora.getTime()) / 86400000);
    if (dias < 0) avisos.push("O certificado está VENCIDO. Envie um novo.");
    else if (dias <= 30) avisos.push(`O certificado vence em ${dias} dia(s).`);
  }
  if (cert.cnpj && cnpjDaEmpresa && cert.cnpj !== cnpjDaEmpresa) {
    avisos.push(
      "O CNPJ do certificado é diferente do CNPJ informado. O portal recusa nota assinada com certificado de outro CNPJ."
    );
  }
  return avisos;
};

/** Data de competência a partir da qual o Regime Normal deve trazer IBS/CBS. */
export const IBS_CBS_OBRIGATORIO_DESDE = "2026-10-01";

/**
 * Avisos sobre a tributação: o que não impede emitir, mas deixa a nota em
 * desconformidade ou é recomendado. Em 2026 o portal NÃO recusa nota sem o
 * grupo IBS/CBS, mas o manual (v1.01, 03/08/2026) o torna obrigatório para
 * competência posterior a 01/10/2026 — a nota sai, e sai irregular.
 *
 * `hoje` é o dia civil do Brasil (AAAA-MM-DD).
 */
export const avisosDaTributacao = (cfg: Record<string, any>, hoje: string): string[] => {
  const avisos: string[] = [];
  const temIbs = Boolean(cfg.ibsCbsCst && cfg.ibsCbsClassTrib);
  if (cfg.simplesNacional === 1 && !temIbs && hoje >= IBS_CBS_OBRIGATORIO_DESDE) {
    avisos.push(
      "Empresa fora do Simples: desde 01/10/2026 a NFS-e deve trazer o IBS e a CBS. O portal ainda não recusa em 2026, mas a nota sai em desconformidade. Peça ao contador o CST, a classificação tributária e o indicador de operação."
    );
  }
  if (cfg.simplesNacional && cfg.simplesNacional !== 1 && !temIbs) {
    avisos.push(
      "Optante pelo Simples: o grupo IBS/CBS passa a ser exigido em 2027. Pode ficar em branco por enquanto."
    );
  }
  if (!cfg.codigoNbs) {
    avisos.push(
      "Sem o código NBS do serviço. Ele é a base da classificação do IBS/CBS; peça ao contador junto com o código de tributação."
    );
  }
  if (cfg.simplesNacional && cfg.simplesNacional !== 1 && !cfg.percentualTributosSN) {
    avisos.push(
      "Sem o percentual aproximado de tributos (Lei 12.741): a nota vai como \"não informar\". Se a loja não mostra esse valor em cartaz, informe a alíquota do Simples."
    );
  }
  return avisos;
};
