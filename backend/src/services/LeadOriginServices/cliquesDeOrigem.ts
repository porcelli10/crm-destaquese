import * as crypto from "crypto";
import { set, get } from "../../libs/cache";
import Setting from "../../models/Setting";
import { logger } from "../../utils/logger";

/**
 * O clique no anúncio, guardado até a mensagem chegar.
 *
 * A landing page do cliente registra `{codigo, gclid, utm_*}` aqui e coloca só
 * o `codigo` no texto do `wa.me`. Quando a mensagem chega, o CRM troca o
 * código pelo resto.
 *
 * ## Redis, e não uma tabela
 *
 * Três razões, e a terceira é a que decide:
 *
 * 1. **A vida útil é curta.** Do clique até a primeira mensagem passam
 *    segundos ou minutos. O que precisa durar é o `TicketOrigins.clickId`, que
 *    é uma cópia em Postgres feita no momento da mensagem.
 * 2. **O volume é o do tráfego pago**, não o dos atendimentos. Guardar cada
 *    clique para sempre é uma tabela que só cresce para responder uma pergunta
 *    que ninguém fez ainda.
 * 3. **O endereço que grava isto é PÚBLICO e sem login.** Em Redis com prazo,
 *    abuso custa memória que expira sozinha; em Postgres, custa disco que
 *    fica. Para um endpoint que qualquer um alcança, essa diferença é a que
 *    importa.
 *
 * O preço, e é real: **não dá para medir quantos cliques viraram conversa.**
 * Se um dia isso for necessário, é uma tabela nova — não uma mudança aqui.
 */

/**
 * 30 dias.
 *
 * Generoso de propósito: o normal é o clique virar mensagem em minutos, mas
 * existe quem clique no anúncio, salve o número e só escreva na semana
 * seguinte. Trinta dias cobrem isso e ainda expiram sozinhos.
 */
const VALIDADE_EM_SEGUNDOS = 30 * 24 * 60 * 60;

/** O que a landing pode mandar. Campo fora desta lista é DESCARTADO. */
const CAMPOS_ACEITOS = [
  "gclid",
  "wbraid",
  "gbraid",
  "fbclid",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "pagina"
] as const;

/**
 * Cada valor é cortado em 512 caracteres.
 *
 * O endpoint é público: sem teto, qualquer um encheria o Redis com um POST. O
 * `gclid` real tem ~90 caracteres e o mais longo dos utm raramente passa de
 * 100 — 512 é folga larga sem ser um cheque em branco.
 */
const TAMANHO_MAXIMO_DO_VALOR = 512;

export interface CliqueRegistrado {
  gclid?: string;
  wbraid?: string;
  gbraid?: string;
  fbclid?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  pagina?: string;
  em?: string;
}

const chaveDoClique = (companyId: number, codigo: string) =>
  `lead:clique:${companyId}:${codigo}`;

/**
 * Só o que está em `CAMPOS_ACEITOS`, cada um cortado no teto.
 *
 * Lista de permitidos e não de proibidos: com uma lista de proibidos, o
 * primeiro campo que alguém inventasse entraria.
 */
export const limparPayload = (bruto: any): CliqueRegistrado => {
  const limpo: any = {};
  if (!bruto || typeof bruto !== "object") return limpo;

  CAMPOS_ACEITOS.forEach(campo => {
    const valor = bruto[campo];
    if (typeof valor === "string" && valor.trim()) {
      limpo[campo] = valor.trim().slice(0, TAMANHO_MAXIMO_DO_VALOR);
    }
  });

  return limpo;
};

export const registrarClique = async (
  companyId: number,
  codigo: string,
  dados: CliqueRegistrado
): Promise<void> => {
  const payload = { ...limparPayload(dados), em: new Date().toISOString() };

  await set(
    chaveDoClique(companyId, codigo),
    JSON.stringify(payload),
    "EX",
    VALIDADE_EM_SEGUNDOS
  );
};

/**
 * Nunca lança: se o Redis estiver fora, a origem cai na regra de FRASE em vez
 * de sumir. Degradar é o desenho, não um acidente.
 */
export const lerClique = async (
  companyId: number,
  codigo: string
): Promise<CliqueRegistrado | null> => {
  try {
    const bruto = await get(chaveDoClique(companyId, codigo));
    return bruto ? JSON.parse(bruto) : null;
  } catch (err) {
    logger.error(`Falha ao ler o clique ${codigo} da empresa ${companyId}: ${err}`);
    return null;
  }
};

/* ------------------------------------------------------------------ *
 *  A chave pública da empresa
 * ------------------------------------------------------------------ */

export const CHAVE_PUBLICA_SETTING = "leadOriginPublicKey";

/**
 * A chave que vai no JavaScript da landing page.
 *
 * **Não reaproveite o token da conexão** (`tokenAuth`), que seria o caminho
 * óbvio: aquele token lê o catálogo de produtos inteiro pelo
 * `/api/products/search`. Numa página pública, o código-fonte é visível para
 * qualquer visitante — seria entregar o estoque do cliente junto com o
 * rastreamento.
 *
 * Esta chave só serve para gravar um clique com prazo de validade. O pior que
 * alguém com ela faz é plantar origem falsa na própria empresa do dono da
 * chave, e isso não vale nada para ninguém de fora.
 */
export const chavePublicaDaEmpresa = async (
  companyId: number
): Promise<string> => {
  const [registro] = await Setting.findOrCreate({
    where: { companyId, key: CHAVE_PUBLICA_SETTING },
    defaults: {
      companyId,
      key: CHAVE_PUBLICA_SETTING,
      // 128 bits, como o token da O.S. pública: não enumerável.
      value: crypto.randomBytes(16).toString("hex")
    } as any
  });

  return registro.value;
};

/**
 * De quem é esta chave.
 *
 * A empresa vem SEMPRE daqui, nunca do corpo do POST — é o que impede alguém
 * de registrar cliques dentro da empresa de outro. Mesma regra do `state` do
 * callback do Google e do Instagram.
 */
export const empresaDaChavePublica = async (
  chave?: string | null
): Promise<number | null> => {
  if (!chave || !/^[a-f0-9]{32}$/.test(String(chave))) return null;

  const registro = await Setting.findOne({
    where: { key: CHAVE_PUBLICA_SETTING, value: String(chave) }
  });

  return registro ? registro.companyId : null;
};
