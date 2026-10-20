import * as crypto from "crypto";
import { set, get } from "../../libs/cache";
import { Op } from "sequelize";
import Setting from "../../models/Setting";
import LeadClick from "../../models/LeadClick";
import { logger } from "../../utils/logger";
import { campanhaDoClique } from "../../helpers/campanhaDoClique";

/**
 * O clique no anúncio, guardado até a mensagem chegar.
 *
 * A landing page do cliente registra `{codigo, gclid, utm_*}` aqui e coloca só
 * o `codigo` no texto do `wa.me`. Quando a mensagem chega, o CRM troca o
 * código pelo resto.
 *
 * ## Redis NA FRENTE, tabela por baixo (14/10/2026)
 *
 * Nasceu só em Redis, e a razão era boa: o endereço que grava isto é PÚBLICO e
 * sem login, e abuso em Redis com prazo custa memória que expira sozinha. O
 * preço também estava escrito aqui — "não dá para medir quantos cliques
 * viraram conversa" — e chegou a hora de pagá-lo: na IBTECH, 359 de 612
 * atendimentos novos em 30 dias vinham sem origem e o Google reportava bem mais
 * do que o CRM contava, sem como separar "o lead apagou o código" de "nem
 * chegou a enviar".
 *
 * Por isso cada clique também vai para `LeadClicks`:
 *
 * - **Redis continua sendo a leitura rápida** do caminho da mensagem; a tabela
 *   é o que sobra quando ele expira ou está fora, e o que mede o funil.
 * - **O abuso é contido por desenho**: valores cortados, índice único por
 *   `(empresa, código)` — o mesmo código repetido vale uma linha — e limpeza
 *   dos mais velhos que 180 dias, feita aos poucos nas próprias gravações.
 * - **Falhar numa das duas não derruba a outra** nem a página do cliente.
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
  "gad_campaignid",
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
  gad_campaignid?: string;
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

/** Cliques mais velhos que isto saem da tabela. */
const RETENCAO_EM_DIAS = 180;
/** Em média uma limpeza a cada 200 gravações: sem job novo para manter vivo. */
const CHANCE_DE_LIMPEZA = 1 / 200;

const paraLinha = (companyId: number, codigo: string, p: CliqueRegistrado) => ({
  companyId,
  code: codigo,
  gclid: p.gclid || null,
  wbraid: p.wbraid || null,
  gbraid: p.gbraid || null,
  fbclid: p.fbclid || null,
  utmSource: p.utm_source || null,
  utmMedium: p.utm_medium || null,
  // Sem `utm_campaign`, o ID que o Google põe no link (`gad_campaignid`):
  // sem isto o funil por campanha mostra tudo como "(sem campanha)".
  utmCampaign: campanhaDoClique(p),
  utmContent: p.utm_content || null,
  utmTerm: p.utm_term || null,
  page: p.pagina || null
});

const daLinha = (l: any): CliqueRegistrado => {
  const c: any = {};
  if (l.gclid) c.gclid = l.gclid;
  if (l.wbraid) c.wbraid = l.wbraid;
  if (l.gbraid) c.gbraid = l.gbraid;
  if (l.fbclid) c.fbclid = l.fbclid;
  if (l.utmSource) c.utm_source = l.utmSource;
  if (l.utmMedium) c.utm_medium = l.utmMedium;
  if (l.utmCampaign) c.utm_campaign = l.utmCampaign;
  if (l.utmContent) c.utm_content = l.utmContent;
  if (l.utmTerm) c.utm_term = l.utmTerm;
  if (l.page) c.pagina = l.page;
  if (l.createdAt) c.em = new Date(l.createdAt).toISOString();
  return c;
};

export const registrarClique = async (
  companyId: number,
  codigo: string,
  dados: CliqueRegistrado
): Promise<void> => {
  const payload = { ...limparPayload(dados), em: new Date().toISOString() };

  try {
    await set(
      chaveDoClique(companyId, codigo),
      JSON.stringify(payload),
      "EX",
      VALIDADE_EM_SEGUNDOS
    );
  } catch (err) {
    // O Redis fora não pode impedir o registro na tabela, que é quem mede.
    logger.error(`[lead-origin] Redis falhou ao guardar o clique ${codigo}: ${err}`);
  }

  try {
    await LeadClick.findOrCreate({
      where: { companyId, code: codigo },
      defaults: paraLinha(companyId, codigo, payload) as any
    });

    if (Math.random() < CHANCE_DE_LIMPEZA) {
      const limite = new Date(Date.now() - RETENCAO_EM_DIAS * 24 * 3600 * 1000);
      LeadClick.destroy({ where: { companyId, createdAt: { [Op.lt]: limite } } }).catch(
        err => logger.warn(`[lead-origin] limpeza de cliques falhou: ${err}`)
      );
    }
  } catch (err) {
    logger.error(`[lead-origin] falha ao gravar o clique ${codigo} na tabela: ${err}`);
  }
};

/**
 * O clique virou conversa: amarra o código ao atendimento.
 *
 * Só preenche quando ainda está vazio — o mesmo código colado em duas conversas
 * (alguém repassou o link) conta para a primeira, que é a que o clique gerou.
 * Nunca lança: é medição, não pode atrapalhar a atribuição.
 */
export const marcarCliqueComoConversa = async (
  companyId: number,
  codigo: string,
  ticketId: number
): Promise<void> => {
  try {
    await LeadClick.update(
      { ticketId, matchedAt: new Date() } as any,
      { where: { companyId, code: codigo, ticketId: null } }
    );
  } catch (err) {
    logger.warn(`[lead-origin] não consegui marcar o clique ${codigo}: ${err}`);
  }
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
    if (bruto) return JSON.parse(bruto);
  } catch (err) {
    logger.error(`Falha ao ler o clique ${codigo} da empresa ${companyId}: ${err}`);
  }

  // Redis vazio ou fora: a tabela tem o clique (e vale além dos 30 dias dele).
  try {
    const linha = await LeadClick.findOne({ where: { companyId, code: codigo } });
    return linha ? daLinha(linha) : null;
  } catch (err) {
    logger.error(`Falha ao ler o clique ${codigo} da tabela: ${err}`);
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
