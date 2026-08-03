import { Request, Response } from "express";
import moment from "moment";

import AppError from "../errors/AppError";
import { logger } from "../utils/logger";
import {
  ConectarGoogleCalendarService,
  DesconectarGoogleCalendarService,
  EscolherAgendaService,
  ListarAgendasService,
  ListarEventosService,
  StatusGoogleCalendarService,
  UrlDeAutorizacaoService,
  lerState
} from "../services/GoogleCalendarServices/GoogleCalendarService";

const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

export const status = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  return res.status(200).json(await StatusGoogleCalendarService(companyId));
};

/**
 * Devolve a URL da tela de consentimento para o frontend abrir num popup.
 *
 * O redirecionamento é feito pelo NAVEGADOR, não por aqui: se o backend
 * respondesse com um 302, o axios seguiria o redirect por baixo dos panos e o
 * usuário nunca veria a tela do Google.
 */
export const authUrl = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId, id } = req.user;

  return res
    .status(200)
    .json({ url: UrlDeAutorizacaoService(companyId, Number(id)) });
};

// Página mínima que fecha o popup e avisa a janela que o abriu.
const paginaDeFechamento = (ok: boolean, mensagem: string): string => {
  const destino = process.env.FRONTEND_URL || "*";
  const texto = mensagem.replace(/</g, "&lt;").replace(/"/g, "&quot;");

  return `<!doctype html>
<html lang="pt-br"><head><meta charset="utf-8"><title>Agenda do Google</title></head>
<body style="font-family: system-ui, sans-serif; padding: 32px; color: #1A1A1A; background: #F5F3EF;">
  <p>${texto}</p>
  <script>
    try {
      window.opener && window.opener.postMessage(
        { source: "google-calendar", ok: ${ok ? "true" : "false"}, message: "${texto}" },
        ${JSON.stringify(destino)}
      );
    } catch (e) {}
    setTimeout(function () { window.close(); }, ${ok ? 300 : 4000});
  </script>
</body></html>`;
};

/**
 * Callback do OAuth. Rota PÚBLICA — quem chega aqui é o navegador redirecionado
 * pelo Google, sem cabeçalho de sessão. Quem identifica a empresa é o `state`
 * assinado, verificado em `lerState`.
 */
export const callback = async (req: Request, res: Response): Promise<void> => {
  const { code, state, error } = req.query as Record<string, string>;

  try {
    if (error) {
      throw new AppError(
        error === "access_denied"
          ? "Autorização cancelada."
          : `O Google recusou a autorização (${error}).`,
        400
      );
    }
    if (!code || !state) {
      throw new AppError("Retorno do Google incompleto.", 400);
    }

    const { companyId } = lerState(state);
    await ConectarGoogleCalendarService(companyId, code);

    res
      .status(200)
      .send(paginaDeFechamento(true, "Agenda conectada. Pode fechar esta janela."));
  } catch (err: any) {
    logger.error(`Google Calendar: callback falhou: ${err?.message || err}`);
    res
      .status(200)
      .send(
        paginaDeFechamento(
          false,
          err?.message || "Não foi possível conectar a agenda."
        )
      );
  }
};

export const calendars = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId } = req.user;

  return res
    .status(200)
    .json({ calendars: await ListarAgendasService(companyId) });
};

export const chooseCalendar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId } = req.user;
  const { calendarId } = req.body;

  if (!calendarId || typeof calendarId !== "string") {
    throw new AppError("Informe qual agenda usar.", 400);
  }

  return res
    .status(200)
    .json(await EscolherAgendaService(companyId, calendarId));
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId } = req.user;

  await DesconectarGoogleCalendarService(companyId);

  return res.status(200).json({ message: "Agenda desconectada" });
};

export const events = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const { start, end } = req.query as Record<string, string>;

  // A janela vem da tela (o mês/semana visível). Sem datas válidas não há o que
  // buscar — e mandar um intervalo aberto ao Google traria a agenda inteira.
  if (!moment(start, moment.ISO_8601).isValid() || !moment(end, moment.ISO_8601).isValid()) {
    throw new AppError("Período inválido.", 400);
  }

  const eventos = await ListarEventosService(
    companyId,
    new Date(start),
    new Date(end)
  );

  return res.status(200).json({ events: eventos });
};
