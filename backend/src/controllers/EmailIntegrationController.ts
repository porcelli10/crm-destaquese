import { Request, Response } from "express";

import AppError from "../errors/AppError";
import {
  mostrar,
  PROVEDORES_DE_EMAIL,
  remover,
  salvar,
  testar
} from "../services/EmailServices/EmailIntegrationService";
import {
  conferirDescadastro,
  descadastrar
} from "../services/EmailServices/EmailOptOutService";

/**
 * A conta de e-mail da empresa.
 *
 * **Admin, inclusive para LER**: a resposta traz o servidor, o usuário e o
 * remetente. A senha nunca sai — quem monta a resposta é o `paraTela`.
 */

const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
};

/** GET /email-integration */
export const index = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  return res.json({
    integracao: await mostrar(req.user.companyId),
    provedores: PROVEDORES_DE_EMAIL
  });
};

/** PUT /email-integration */
export const update = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  const {
    provider,
    host,
    port,
    secure,
    username,
    password,
    fromEmail,
    fromName,
    replyTo,
    active
  } = req.body || {};

  return res.json(
    await salvar({
      companyId: req.user.companyId,
      provider,
      host,
      port,
      secure,
      username,
      password,
      fromEmail,
      fromName,
      replyTo,
      active
    })
  );
};

/** DELETE /email-integration */
export const remove = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  await remover(req.user.companyId);

  return res.json({ ok: true });
};

/**
 * POST /email-integration/test
 *
 * Handshake + AUTH, sem mandar e-mail para ninguém. Nunca responde 500: a
 * falha é a resposta, com o motivo traduzido — "conecte a conta", "a senha do
 * Gmail precisa ser uma senha de app" e "a porta está errada" pedem ações
 * diferentes, e um 500 não distingue nenhuma. Mesma régua da rota de públicos
 * da Meta.
 */
export const test = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  return res.json(await testar(req.user.companyId, req.body || {}));
};

/**
 * GET|POST /public/email/descadastro
 *
 * **Pública, e tem de continuar assim**: quem chega aqui é o navegador de quem
 * recebeu o e-mail, sem sessão nenhuma — como o callback do Google e a página
 * da roleta.
 *
 * Quem autoriza é a **assinatura** (HMAC do par e-mail+empresa com o
 * `JWT_SECRET`). Sem ela, um `curl` descadastraria qualquer cliente de
 * qualquer loja, e a loja pararia de conseguir cobrar sem nada dizendo por
 * quê. Não troque a assinatura por um `?email=` solto.
 *
 * Aceita **POST** além de GET por causa do `List-Unsubscribe-Post`
 * (RFC 8058): é ele que faz o Gmail desenhar o botão nativo de cancelar
 * inscrição, e o Gmail chama por POST.
 *
 * Responde **200 sempre**, inclusive quando a assinatura não confere. Um 4xx
 * deixaria na tela de quem só quis sair da lista uma página de erro do
 * navegador — e a próxima coisa que essa pessoa aperta é o botão de spam, que
 * é justamente o que este link existe para evitar.
 */
export const unsubscribe = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const email = String(req.query.email || "");
  const bruto = String(req.query.empresa || "");
  const assinatura = String(req.query.a || "");

  const companyId = bruto ? Number(bruto) : null;

  const pagina = (titulo: string, texto: string) =>
    res.status(200).send(
      `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">` +
        `<meta name="viewport" content="width=device-width,initial-scale=1">` +
        `<title>${titulo}</title></head>` +
        `<body style="margin:0;padding:48px 24px;background:#F5F3EF;` +
        `font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;` +
        `color:#1A1A1A"><div style="max-width:420px;margin:0 auto;` +
        `background:#FFF;border:1px solid #E5E2DA;border-radius:8px;padding:32px">` +
        `<h1 style="margin:0 0 12px;font-size:20px">${titulo}</h1>` +
        `<p style="margin:0;font-size:15px;line-height:1.6;color:#6B6B6B">${texto}</p>` +
        `</div></body></html>`
    );

  if (!email || !conferirDescadastro(email, companyId, assinatura)) {
    return pagina(
      "Link inválido",
      "Não foi possível confirmar este pedido. Responda ao e-mail que você " +
        "recebeu pedindo o cancelamento, que a loja faz a remoção."
    );
  }

  await descadastrar({
    email,
    companyId: Number.isFinite(companyId as number) ? companyId : null,
    motivo: "clicou no link do e-mail"
  });

  return pagina(
    "Pronto, você foi removido",
    "Você não vai mais receber e-mails desta loja. Se isso foi engano, " +
      "é só falar com ela pelo WhatsApp."
  );
};
