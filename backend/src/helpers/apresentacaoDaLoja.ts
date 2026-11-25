/**
 * A "apresentação da loja" na O.S. (2026-11-25): foto da fachada, foto do
 * dono e um texto de venda, impressos no PDF e mostrados na página pública.
 * Pedido de cliente que queria a O.S. "vendendo" a loja, não só registrando
 * o conserto.
 *
 * Guardada como UM JSON por empresa em `Settings.serviceOrderBranding`.
 * Aqui ficam as regras puras: ler o JSON sem confiar nele e limitar os textos.
 *
 * ## Os tetos são de PAPEL
 *
 * Tudo isto entra numa faixa do PDF que vai ao cliente. Um texto de 3.000
 * caracteres empurraria o termo de garantia e as assinaturas para outra
 * página; 600 cabem em um parágrafo legível ao lado da foto.
 */

export const LIMITES = {
  title: 80,
  text: 600,
  ownerName: 60,
  ownerRole: 60
} as const;

export interface ApresentacaoDaLoja {
  title: string;
  text: string;
  ownerName: string;
  ownerRole: string;
  facadeFile: string | null;
  ownerFile: string | null;
}

export const APRESENTACAO_VAZIA: ApresentacaoDaLoja = {
  title: "",
  text: "",
  ownerName: "",
  ownerRole: "",
  facadeFile: null,
  ownerFile: null
};

const texto = (valor: any, limite: number): string =>
  String(valor ?? "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, limite);

// Só o NOME do arquivo, como no resto do sistema: um valor estranho no banco
// não pode escapar da pasta public/.
const arquivo = (valor: any): string | null => {
  const nome = String(valor ?? "").trim();
  if (!nome || nome.includes("/") || nome.includes("\\") || nome.includes("..")) {
    return null;
  }
  return nome;
};

/** Lê o que está gravado. JSON quebrado vira vazio, nunca erro. */
export const lerApresentacao = (bruto: any): ApresentacaoDaLoja => {
  let dados: any = {};
  if (bruto && typeof bruto === "object") dados = bruto;
  else if (typeof bruto === "string" && bruto.trim()) {
    try {
      dados = JSON.parse(bruto);
    } catch (e) {
      dados = {};
    }
  }
  if (!dados || typeof dados !== "object") dados = {};

  return {
    title: texto(dados.title, LIMITES.title),
    text: texto(dados.text, LIMITES.text),
    ownerName: texto(dados.ownerName, LIMITES.ownerName),
    ownerRole: texto(dados.ownerRole, LIMITES.ownerRole),
    facadeFile: arquivo(dados.facadeFile),
    ownerFile: arquivo(dados.ownerFile)
  };
};

/**
 * Aplica os TEXTOS vindos da tela sobre o que está gravado. As fotos não
 * entram por aqui (têm rota de upload própria), e campo ausente no corpo não
 * mexe no gravado.
 */
export const aplicarTextos = (
  atual: ApresentacaoDaLoja,
  corpo: any
): ApresentacaoDaLoja => {
  const novo = { ...atual };
  (Object.keys(LIMITES) as Array<keyof typeof LIMITES>).forEach(campo => {
    if (corpo && corpo[campo] !== undefined) {
      novo[campo] = texto(corpo[campo], LIMITES[campo]);
    }
  });
  return novo;
};

/** Há alguma coisa para mostrar? Sem nada, o PDF não ganha a seção. */
export const temApresentacao = (a: ApresentacaoDaLoja): boolean =>
  Boolean(a.title || a.text || a.facadeFile || a.ownerFile || a.ownerName);
