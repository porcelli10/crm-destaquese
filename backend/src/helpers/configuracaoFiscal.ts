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

export const AMBIENTES = ["homologacao", "producao"];

const soDigitos = (v: any): string => String(v ?? "").replace(/\D/g, "");

const vazio = (v: any): boolean =>
  v === undefined || v === null || String(v).trim() === "";

/** Dígito verificador do CNPJ (numérico). Recusa os de dígito repetido. */
export const cnpjValido = (valor: any): boolean => {
  const c = soDigitos(valor);
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const dv = (base: string, pesos: number[]) => {
    const soma = base
      .split("")
      .reduce((acc, d, i) => acc + Number(d) * pesos[i], 0);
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
}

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
    else valores.cnpj = soDigitos(entrada.cnpj);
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
    valores.permitirAtendentes = [true, "true", 1, "1", "enabled"].includes(
      entrada.permitirAtendentes
    );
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
