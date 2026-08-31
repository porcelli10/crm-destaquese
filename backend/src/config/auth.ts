import { duracaoParaMs } from "../helpers/duracaoParaMs";

// Segredos de JWT são obrigatórios. Sem eles o app não deve subir: rodar com um
// fallback público (o antigo "mysecret") permitiria a qualquer um forjar tokens.
const secret = process.env.JWT_SECRET;
const refreshSecret = process.env.JWT_REFRESH_SECRET;

if (!secret || !refreshSecret) {
  throw new Error(
    "JWT_SECRET e JWT_REFRESH_SECRET são obrigatórios (variáveis de ambiente ausentes)."
  );
}

/*
 * O token de acesso vivia 15 MINUTOS, e era essa a origem do "deixei a aba
 * aberta e parou de atualizar" (2026-08-31).
 *
 * Toda a maquinaria que existe para contornar isso — a renovação por relógio no
 * `useAuth`, a reapresentação do token no `reconnect_attempt` do socket, a
 * recarga automática da página — nasceu para tapar uma janela que se fechava a
 * cada 15 minutos. E ela não fecha só com renovação: **o navegador congela aba
 * em segundo plano** (Page Lifecycle), e aba congelada não roda temporizador
 * nenhum. Voltando depois de meia hora, o token guardado já venceu e a primeira
 * reconexão do socket é recusada com "jwt expired".
 *
 * Com 8 horas — uma jornada — a aba de quem passou o dia no painel não
 * atravessa o vencimento. A renovação continua existindo e é ela que torna a
 * sessão indefinida; o prazo maior é o que faz a renovação ter margem de sobra
 * em vez de correr atrás do prejuízo.
 *
 * **O preço, e ele é real:** `isAuth` não confere `tokenVersion` — só o refresh
 * confere. Então um token já emitido continua valendo até vencer, mesmo depois
 * de a pessoa sair ou de ser desligada. Essa janela era de até 15 min e passa a
 * ser de até 8 h. Quem precisar cortar acesso na hora tem de trocar a senha
 * (que muda o hash, não o token) **e** derrubar a sessão — hoje não há esse
 * botão, e é bom saber disso antes de precisar dele.
 *
 * O refresh sobe de 7 para 30 dias. Ele é REEMITIDO a cada renovação
 * (`SendRefreshToken` roda também no `/auth/refresh_token`), então a aba aberta
 * empurra a janela para a frente sem parar: os 30 dias só valem para o
 * navegador que ficou fechado. Em 7 dias, voltar de férias era login novo.
 *
 * Os dois são ajustáveis por variável de ambiente, e um valor ilegível derruba
 * o boot em vez de virar 500 no login: `sign()` só reclamaria na hora de emitir
 * o token, ou seja, na cara de quem está tentando entrar.
 */
const lerDuracao = (nome: string, padrao: string): string => {
  const valor = (process.env[nome] || "").trim() || padrao;

  if (duracaoParaMs(valor) === null) {
    throw new Error(
      `${nome} inválido: "${valor}". Use número + unidade (s, m, h, d) — por exemplo 30m, 8h ou 30d.`
    );
  }

  return valor;
};

const expiresIn = lerDuracao("JWT_EXPIRES_IN", "8h");
const refreshExpiresIn = lerDuracao("JWT_REFRESH_EXPIRES_IN", "30d");

export default {
  secret,
  expiresIn,
  refreshSecret,
  refreshExpiresIn,
  /** A mesma validade do refresh, para o `maxAge` do cookie. Ver o helper. */
  refreshExpiresInMs: duracaoParaMs(refreshExpiresIn) as number
};
