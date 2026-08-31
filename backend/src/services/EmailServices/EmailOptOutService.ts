import crypto from "crypto";

import EmailOptOut from "../../models/EmailOptOut";
import { logger } from "../../utils/logger";

/**
 * O segredo é lido SOB DEMANDA, não no import.
 *
 * `config/auth` lança quando `JWT_SECRET` não está no ambiente — o que é
 * certo para o boot do servidor e errado como efeito de import: este arquivo é
 * importado pelo despacho de cobrança, então um `import authConfig` no topo
 * fazia **toda a cadeia da cobrança exigir JWT_SECRET só para carregar**, e
 * derrubava a suíte inteira de `EnviarCobrancaService` com uma mensagem que
 * não tem nada a ver com cobrança.
 *
 * A alternativa era mockar `config/auth` em cada spec que tocasse a cobrança,
 * de hoje em diante — empurrar o problema para todo mundo. É a mesma razão
 * pela qual o `numeroBrasileiro` foi extraído do `FindContactByNumber`: quem
 * só precisa da regra não deve carregar o resto junto.
 *
 * Ele **não** cai num padrão quando falta: uma chave previsível tornaria a
 * assinatura adivinhável, e a rota pública que ela protege passaria a aceitar
 * descadastro forjado.
 */
const segredoDeAssinatura = (): string => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
  const authConfig = require("../../config/auth").default;
  return authConfig.secret;
};

/**
 * Quem pediu para não receber e-mail.
 *
 * Espelha o `SmsOptOutService`, com uma diferença que importa: aqui existe um
 * **link de descadastro** dentro da mensagem, então a lista também é
 * alimentada por quem clica — sem passar por atendente nenhum.
 */

/**
 * Minúsculas e aparado. O e-mail é comparado por igualdade, e
 * `Fulano@Gmail.com ` bloqueado não pode deixar `fulano@gmail.com` passar.
 *
 * **Ponto e `+tag` NÃO são removidos**, embora o Gmail os ignore no roteamento.
 * Normalizar isso trataria `joao.silva@gmail.com` e `joaosilva@gmail.com` como
 * a mesma pessoa — verdade no Gmail e **falso** na maioria dos outros
 * provedores, onde são caixas diferentes. Bloquear a caixa errada é pior do
 * que deixar passar: cala uma cobrança legítima sem ninguém saber por quê.
 */
export const normalizarEmail = (email: string): string =>
  String(email || "").trim().toLowerCase();

/** Formato mínimo. Não valida existência — só o que é claramente lixo. */
export const pareceEmail = (email: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizarEmail(email));

/**
 * Está bloqueado para esta empresa?
 *
 * Vale o bloqueio **global** (`companyId` nulo) e o daquela empresa. A consulta
 * é uma só, com os dois na mesma cláusula — duas idas ao banco por e-mail
 * enviado seria o dobro do custo no caminho quente da régua.
 */
export const estaBloqueado = async (
  email: string,
  companyId: number
): Promise<boolean> => {
  const alvo = normalizarEmail(email);
  if (!alvo) return true;

  const { Op } = require("sequelize");

  const achado = await EmailOptOut.findOne({
    where: {
      email: alvo,
      [Op.or]: [{ companyId: null }, { companyId }]
    },
    attributes: ["id"]
  });

  return Boolean(achado);
};

/**
 * Registra o descadastro.
 *
 * `findOrCreate` sobre o índice único parcial: dois cliques no mesmo link — o
 * caso comum, porque a pessoa clica de novo quando a página demora — não podem
 * virar erro na cara de quem só quis sair da lista.
 */
export const descadastrar = async ({
  email,
  companyId,
  motivo
}: {
  email: string;
  companyId: number | null;
  motivo?: string;
}): Promise<void> => {
  const alvo = normalizarEmail(email);
  if (!alvo) return;

  await EmailOptOut.findOrCreate({
    where: { email: alvo, companyId },
    defaults: {
      email: alvo,
      companyId,
      reason: motivo || "pedido do destinatario"
    } as any
  });

  logger.info(
    `[email] descadastro de ${alvo}` +
      `${companyId ? ` na empresa ${companyId}` : " (global)"}`
  );
};

export const recadastrar = async (
  email: string,
  companyId: number | null
): Promise<void> => {
  await EmailOptOut.destroy({
    where: { email: normalizarEmail(email), companyId }
  });
};

/**
 * O link de descadastro é ASSINADO, e essa é a parte que não pode ser
 * simplificada.
 *
 * A rota que recebe o clique é **pública** — quem chega nela é o navegador de
 * quem recebeu o e-mail, sem sessão nenhuma, como o callback do Google e o da
 * roleta. Se ela aceitasse `?email=x&companyId=9` solto, qualquer um
 * descadastraria qualquer cliente de qualquer loja com um `curl` — e o efeito
 * seria a loja parar de conseguir cobrar sem nada dizendo por quê.
 *
 * A assinatura é HMAC-SHA256 do par (e-mail, empresa) com o `JWT_SECRET`, o
 * mesmo segredo que já assina o `state` do OAuth. Vai truncada em 32 hex: são
 * 128 bits, inadivinháveis, e cabem numa URL que uma pessoa às vezes copia.
 *
 * **Sem prazo de validade**, de propósito, e é a diferença para o `state` do
 * OAuth: um e-mail de cobrança fica meses na caixa, e um link de descadastro
 * que vence é um link que devolve erro justamente para quem está tentando
 * exercer um direito que a LGPD não deixa expirar.
 */
export const assinarDescadastro = (
  email: string,
  companyId: number | null
): string =>
  crypto
    .createHmac("sha256", segredoDeAssinatura())
    .update(`descadastro:${normalizarEmail(email)}:${companyId ?? "global"}`)
    .digest("hex")
    .slice(0, 32);

/**
 * Confere a assinatura em tempo CONSTANTE.
 *
 * `===` entre strings vaza o número de caracteres iguais pelo tempo de
 * resposta, e com isso um atacante monta a assinatura byte a byte. O custo de
 * usar `timingSafeEqual` é zero; o de não usar só aparece depois.
 */
export const conferirDescadastro = (
  email: string,
  companyId: number | null,
  assinatura: string
): boolean => {
  const esperada = Buffer.from(assinarDescadastro(email, companyId));
  const recebida = Buffer.from(String(assinatura || ""));

  if (esperada.length !== recebida.length) return false;

  return crypto.timingSafeEqual(esperada, recebida);
};

export const urlDeDescadastro = (
  email: string,
  companyId: number | null
): string => {
  const base = (process.env.BACKEND_URL || "").replace(/\/+$/, "");
  const assinatura = assinarDescadastro(email, companyId);

  const q = new URLSearchParams({
    email: normalizarEmail(email),
    empresa: String(companyId ?? ""),
    a: assinatura
  });

  return `${base}/public/email/descadastro?${q.toString()}`;
};
