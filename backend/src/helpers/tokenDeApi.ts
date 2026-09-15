import { createHash, randomBytes } from "crypto";

/*
 * O formato do token de API da empresa, e o que dá para saber dele sem banco.
 *
 * Mora em `helpers/` pelo motivo de sempre: o `tokenAuth` e os serviços
 * importam models, e quem só precisa da régua (o teste, a tela que confere o
 * formato) não deve carregar o Sequelize inteiro.
 */

/**
 * O prefixo é o que separa um token de API de um token de CONEXÃO no mesmo
 * cabeçalho `Authorization`. O da conexão é um UUID (`55502219-8478-…`); este
 * começa com `crm_`. Sem o prefixo o `tokenAuth` teria de consultar as duas
 * tabelas a cada chamada — e são milhares por dia só do agente de IA.
 */
export const PREFIXO_DO_TOKEN = "crm_";

/** Quantos caracteres a tela mostra para a pessoa reconhecer o token. */
const TAMANHO_DO_PREFIXO_VISIVEL = 12;

/**
 * 128 bits de `crypto.randomBytes`, nunca `Math.random`: o token dá acesso ao
 * movimento inteiro da empresa. É o mesmo tamanho do token da O.S. pública e
 * da roleta.
 */
export const gerarTokenDeApi = (): string =>
  `${PREFIXO_DO_TOKEN}${randomBytes(16).toString("hex")}`;

export const ehTokenDeApi = (valor: unknown): boolean =>
  typeof valor === "string" && valor.startsWith(PREFIXO_DO_TOKEN);

/**
 * SHA-256 hex. Não é bcrypt de propósito: o token já tem 128 bits de entropia
 * de verdade, então não há dicionário a atacar, e bcrypt custaria ~100 ms em
 * TODA chamada da API externa — que hoje são milhares por dia.
 */
export const hashDoToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

/** O pedaço que a tela mostra: `crm_a1b2c3d4…`. */
export const prefixoVisivel = (token: string): string =>
  token.slice(0, TAMANHO_DO_PREFIXO_VISIVEL);
