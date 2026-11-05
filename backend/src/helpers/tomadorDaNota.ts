import { cnpjValido } from "./configuracaoFiscal";
import { normalizarDataDeNascimento } from "./aniversario";

/*
 * O TOMADOR da NFS-e (o cliente da O.S.): documento, endereço e o que falta
 * para a nota. Puro — sem banco.
 *
 * Nada aqui RECUSA salvar a O.S. O balcão não pode travar porque o cliente não
 * lembra o CPF: o documento inválido fica como foi digitado, e quem diz que
 * ele impede a nota é `pendenciasDaNfse`.
 */

const soDigitos = (v: any): string => String(v ?? "").replace(/\D/g, "");
const texto = (v: any): string => String(v ?? "").trim();

export const cpfValido = (valor: any): boolean => {
  const c = soDigitos(valor);
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  const dv = (base: string) => {
    const soma = base
      .split("")
      .reduce((acc, d, i) => acc + Number(d) * (base.length + 1 - i), 0);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  const d1 = dv(c.slice(0, 9));
  const d2 = dv(c.slice(0, 9) + d1);
  return c.endsWith(`${d1}${d2}`);
};

export interface Documento {
  tipo: "cpf" | "cnpj" | null;
  digitos: string;
  valido: boolean;
  formatado: string;
}

export const lerDocumento = (valor: any): Documento => {
  const digitos = soDigitos(valor);
  if (digitos.length === 11) {
    return {
      tipo: "cpf",
      digitos,
      valido: cpfValido(digitos),
      formatado: digitos.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")
    };
  }
  if (digitos.length === 14) {
    return {
      tipo: "cnpj",
      digitos,
      valido: cnpjValido(digitos),
      formatado: digitos.replace(
        /(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/,
        "$1.$2.$3/$4-$5"
      )
    };
  }
  return { tipo: null, digitos, valido: false, formatado: texto(valor) };
};

export const CAMPOS_DE_ENDERECO = [
  "addressZip",
  "addressStreet",
  "addressNumber",
  "addressComplement",
  "addressDistrict",
  "addressCity",
  "addressState",
  "addressCityCode"
];

/** Os campos que a nota exige para o endereço (o complemento é opcional). */
const OBRIGATORIOS_DO_ENDERECO: [string, string][] = [
  ["addressZip", "CEP"],
  ["addressStreet", "rua"],
  ["addressNumber", "número"],
  ["addressDistrict", "bairro"],
  ["addressCity", "cidade"],
  ["addressState", "UF"],
  ["addressCityCode", "código IBGE da cidade"]
];

/**
 * Normaliza o que veio da tela, só nos campos PRESENTES (ausente não mexe no
 * gravado). Documento válido sai formatado; inválido fica como foi digitado.
 */
export const normalizarTomador = (dados: Record<string, any>): Record<string, any> => {
  const saida: Record<string, any> = {};

  if (dados.customerDocument !== undefined) {
    if (!texto(dados.customerDocument)) saida.customerDocument = null;
    else {
      const doc = lerDocumento(dados.customerDocument);
      saida.customerDocument = doc.valido ? doc.formatado : texto(dados.customerDocument);
    }
  }

  if (dados.customerEmail !== undefined) {
    saida.customerEmail = texto(dados.customerEmail).toLowerCase() || null;
  }

  // Data que não existe vira nulo em vez de travar o salvar (a coluna é DATEONLY).
  if (dados.customerBirthDate !== undefined) {
    saida.customerBirthDate = normalizarDataDeNascimento(dados.customerBirthDate);
  }

  CAMPOS_DE_ENDERECO.forEach(campo => {
    if (dados[campo] === undefined) return;
    let v = texto(dados[campo]);
    if (campo === "addressZip") v = soDigitos(v).slice(0, 8);
    if (campo === "addressCityCode") v = soDigitos(v).slice(0, 7);
    if (campo === "addressState") v = v.toUpperCase().slice(0, 2);
    saida[campo] = v || null;
  });

  return saida;
};

const cepFormatado = (cep: string) =>
  cep.length === 8 ? `${cep.slice(0, 5)}-${cep.slice(5)}` : cep;

/**
 * O texto do endereço a partir dos campos — o que o PDF imprime. `null` quando
 * não há rua (aí o texto antigo, digitado à mão, continua valendo).
 */
export const montarTextoDoEndereco = (e: Record<string, any>): string | null => {
  const rua = texto(e.addressStreet);
  if (!rua) return null;
  const linha1 = [rua, texto(e.addressNumber) || "s/n", texto(e.addressComplement)]
    .filter(Boolean)
    .join(", ");
  const cidade = [texto(e.addressCity), texto(e.addressState)].filter(Boolean).join("/");
  const resto = [texto(e.addressDistrict), cidade].filter(Boolean).join(", ");
  const cep = texto(e.addressZip) ? ` - CEP ${cepFormatado(texto(e.addressZip))}` : "";
  return `${linha1}${resto ? ` - ${resto}` : ""}${cep}`;
};

/** O que falta no endereço; vazio = completo. */
export const faltaNoEndereco = (e: Record<string, any>): string[] =>
  OBRIGATORIOS_DO_ENDERECO.filter(([campo]) => !texto(e[campo])).map(([, nome]) => nome);

/** Mão de obra e peças separadas: a NFS-e sai só sobre o serviço. */
export const subtotaisDaOs = (
  items: { type?: string; quantity?: any; unitPrice?: any }[] = []
) => {
  let servicos = 0;
  let pecas = 0;
  items.forEach(item => {
    const valor = Number(item.quantity || 0) * Number(item.unitPrice || 0);
    if (!Number.isFinite(valor)) return;
    if (item.type === "peca") pecas += valor;
    else servicos += valor;
  });
  const arredondar = (n: number) => Math.round(n * 100) / 100;
  return { servicos: arredondar(servicos), pecas: arredondar(pecas) };
};

export interface Pendencias {
  /** Impedem a nota. */
  pendencias: string[];
  /** Não impedem, mas quem emite precisa saber. */
  avisos: string[];
}

/**
 * O que impede a NFS-e desta O.S. `faltandoNaEmpresa` vem de
 * `camposFaltando` da configuração fiscal.
 *
 * Tomador sem documento e sem endereço é AVISO, não pendência: na NFS-e
 * nacional a identificação do tomador pessoa física pode ser omitida, mas cada
 * município decide o que aceita — por isso o texto manda confirmar com o
 * contador. CNPJ (empresa) exige o endereço.
 */
export const pendenciasDaNfse = (
  os: Record<string, any>,
  items: any[],
  faltandoNaEmpresa: string[]
): Pendencias => {
  const pendencias: string[] = [];
  const avisos: string[] = [];

  if (faltandoNaEmpresa.length) {
    pendencias.push(
      `Configuração fiscal da empresa incompleta (Configurações › Nota fiscal): ${faltandoNaEmpresa.join(", ")}.`
    );
  }

  const { servicos, pecas } = subtotaisDaOs(items);
  if (servicos <= 0) {
    pendencias.push("Sem valor de serviço (mão de obra): a NFS-e sai só sobre o serviço.");
  }
  if (pecas > 0) {
    avisos.push("As peças não entram na NFS-e; elas pedem nota de produto, à parte.");
  }

  const doc = lerDocumento(os.customerDocument);
  if (!texto(os.customerDocument)) {
    avisos.push(
      "Sem CPF/CNPJ do cliente: a nota sairia sem identificar o tomador. Confirme com o contador se a prefeitura aceita."
    );
  } else if (!doc.tipo || !doc.valido) {
    pendencias.push("O CPF/CNPJ do cliente é inválido.");
  }

  const algumEndereco = CAMPOS_DE_ENDERECO.some(c => texto(os[c]));
  const falta = faltaNoEndereco(os);
  if (algumEndereco && falta.length) {
    pendencias.push(`Endereço do cliente incompleto: falta ${falta.join(", ")}.`);
  } else if (!algumEndereco) {
    if (doc.tipo === "cnpj" && doc.valido) {
      pendencias.push("Cliente empresa (CNPJ): informe o endereço completo.");
    } else if (texto(os.address)) {
      avisos.push(
        "O endereço está só como texto livre. Preencha pelo CEP para ele ir na nota."
      );
    }
  }

  return { pendencias, avisos };
};
