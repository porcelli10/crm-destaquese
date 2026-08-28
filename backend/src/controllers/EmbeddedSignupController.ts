import { Request, Response } from "express";
import AppError from "../errors/AppError";
import { logger } from "../utils/logger";
import EmbeddedSignupService from "../services/WABAServices/EmbeddedSignupService";

/**
 * Recebe os dados do Embedded Signup da Meta (vindos do popup do Facebook),
 * troca o code por um token, inscreve o app na WABA e — quando for o caso —
 * registra o número na Cloud API.
 *
 * ## Quem decide se registra é a META, não a tela
 *
 * O `POST /{phone-number-id}/register` num número em Coexistência **desconecta
 * o app WhatsApp Business do celular do cliente**. Por isso, até 2026-08-28, o
 * controller ignorava o pedido do frontend e pulava o registro SEMPRE: um
 * bundle antigo em cache mandando `coexistence: false` teria esse estrago.
 *
 * O preço foi alto e invisível: **nenhum número podia ser conectado fora da
 * Coexistência**. Quem não usa o app WhatsApp Business naquele número, ou o
 * instalou há menos de 7 dias, simplesmente não conseguia conectar — e o
 * sintoma lia como "só funciona com a conta do Carlos".
 *
 * A saída não é voltar a confiar num booleano da tela. É perguntar à Meta qual
 * fluxo REALMENTE rodou, pelo `event` do `sessionInfoVersion: "3"`:
 *
 * | evento | o que aconteceu | registra? |
 * |---|---|---|
 * | `FINISH` | onboarding comum, número novo na nuvem | **sim** |
 * | `FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING` | Coexistência | não |
 * | qualquer outro, ou ausente | não sabemos | **não** |
 *
 * **Só o `FINISH` explícito registra**, e essa assimetria é deliberada: pular o
 * registro de um número que precisava dele falha alto e se conserta com um
 * clique; registrar um número em Coexistência derruba o WhatsApp do cliente e
 * não tem desfazer. Na dúvida, o lado seguro é não registrar.
 *
 * Bundle antigo não manda `event` nenhum e cai no "não registra" — exatamente
 * o comportamento que valia antes desta mudança.
 *
 * POST /whatsapp/embedded-signup
 * body: { code, wabaId, phoneNumberId, event? }
 */

/** O único evento da Meta que significa "onboarding comum concluído". */
export const EVENTO_ONBOARDING_COMUM = "FINISH";

export const deveRegistrarNumero = (evento?: string | null): boolean =>
  evento === EVENTO_ONBOARDING_COMUM;

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { code, wabaId, phoneNumberId, event } = req.body;

  if (!code || !wabaId || !phoneNumberId) {
    throw new AppError(
      "Dados incompletos do Embedded Signup (code, wabaId e phoneNumberId são obrigatórios).",
      400
    );
  }

  const registrar = deveRegistrarNumero(event);

  logger.info(
    `[embedded-signup] waba ${wabaId}, número ${phoneNumberId}, ` +
      `evento "${event || "(ausente)"}" — ${
        registrar ? "onboarding comum: REGISTRA" : "Coexistência: pula o registro"
      }`
  );

  try {
    const result = await EmbeddedSignupService(
      code,
      wabaId,
      phoneNumberId,
      !registrar
    );
    return res.status(200).json(result);
  } catch (err: any) {
    const metaMsg = err?.response?.data?.error?.message;

    /*
     * A mensagem da META vai à tela, não a genérica.
     *
     * É ela que distingue "número já registrado em outra WABA" de "o app do
     * celular não foi encontrado" — e as duas pedem coisas opostas de quem
     * está tentando conectar.
     */
    logger.warn(
      `[embedded-signup] falhou na waba ${wabaId}: ${metaMsg || err.message}`
    );

    throw new AppError(metaMsg || err.message || "Falha no Embedded Signup", 400);
  }
};
