import { Response } from "express";
import authConfig from "../config/auth";

// Frontend e backend ficam em subdomínios/origens diferentes (ex.:
// crm-destaquese... e apicrm...). Para o navegador ENVIAR o cookie do refresh
// token em requisições cross-origin com credenciais, ele precisa de
// `SameSite=None; Secure` (só sobre HTTPS). Em dev (http/localhost) usamos
// `lax` sem secure, senão o cookie nem é gravado.
const isSecure =
  process.env.NODE_ENV === "production" ||
  (process.env.BACKEND_URL || "").startsWith("https");

/*
 * O cookie tem PRAZO, e sem ele a sessão morria ao fechar o navegador.
 *
 * Sem `maxAge` o `jrt` é cookie de SESSÃO: ele existe enquanto a janela estiver
 * aberta e some quando ela fecha — inclusive quando o Chrome se reinicia
 * sozinho para atualizar. O refresh token dentro dele valia 30 dias e o
 * portador durava até o fim do expediente: na manhã seguinte não havia o que
 * renovar, o primeiro 403 do token de acesso não tinha como virar token novo, e
 * a pessoa caía na tela de login sem nada ter expirado de verdade.
 *
 * O prazo sai de `authConfig`, nunca de um número escrito aqui: cookie e JWT
 * têm de vencer JUNTOS. Cookie sobrevivendo ao JWT devolve `ERR_SESSION_EXPIRED`
 * na renovação; JWT sobrevivendo ao cookie não tem por onde ser apresentado. Os
 * dois erros terminam do mesmo jeito — deslogado —, e nenhum diz o motivo.
 *
 * `maxAge` ausente (duração ilegível) volta ao cookie de sessão em vez de virar
 * um prazo inventado. Na prática não acontece: `config/auth` recusa subir com
 * duração que não sabe ler.
 */
export const SendRefreshToken = (res: Response, token: string): void => {
  res.cookie("jrt", token, {
    httpOnly: true,
    secure: isSecure,
    sameSite: isSecure ? "none" : "lax",
    ...(authConfig.refreshExpiresInMs
      ? { maxAge: authConfig.refreshExpiresInMs }
      : {})
  });
};
