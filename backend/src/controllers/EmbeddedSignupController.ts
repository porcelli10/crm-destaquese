import { Request, Response } from "express";
import AppError from "../errors/AppError";
import { logger } from "../utils/logger";
import EmbeddedSignupService from "../services/WABAServices/EmbeddedSignupService";

/**
 * Recebe os dados do Embedded Signup da Meta (vindos do popup do Facebook),
 * troca o code por um token e inscreve o app na WABA do cliente.
 *
 * ## Um fluxo só, para todo mundo
 *
 * Não há mais escolha na tela entre "Coexistência" e "onboarding comum": quem
 * decide é a Meta, dentro do próprio Embedded Signup, a partir do número que o
 * cliente digita. Número que já está no app WhatsApp Business cai na
 * Coexistência; os demais seguem o fluxo padrão. O switch que existia aqui
 * pedia ao lojista uma decisão técnica que ele não tem como tomar — e errar
 * significava ou não conseguir concluir, ou migrar o número para a nuvem e
 * matar o app do celular.
 *
 * ## O número NÃO é registrado aqui
 *
 * `POST /{phone-number-id}/register` desconecta o app WhatsApp Business do
 * celular do cliente, e não tem desfazer. Até 2026-09-02 ele rodava sozinho
 * quando a Meta devolvia o evento `FINISH`. A régua estava correta e mesmo
 * assim foi aposentada, por causa de uma data: **a Meta deprecia o Embedded
 * Signup v2 e v3 em 15/10/2026**, e o anúncio diz que o featureType de
 * coexistência não é migrado sozinho — depois da data ele "will default to the
 * standard embedded signup flow". O evento passaria a voltar `FINISH` para
 * todo mundo, e cada conexão nova derrubaria o WhatsApp do celular do cliente,
 * sem uma linha de erro.
 *
 * Quem precisa registrar usa `POST /whatsapp/:id/register-cloud`, um ato
 * deliberado com o aviso na frente. Ver `RegistrarNumeroNaNuvemService`.
 *
 * POST /whatsapp/embedded-signup
 * body: { code, wabaId, phoneNumberId, event?, businessId? }
 */

/** O evento que a Meta devolve quando o fluxo rodado foi o de Coexistência. */
export const EVENTO_COEXISTENCIA = "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING";

/** O evento do onboarding comum — número novo, direto na nuvem. */
export const EVENTO_ONBOARDING_COMUM = "FINISH";

/**
 * A conexão está em Coexistência?
 *
 * A resposta alimenta `Whatsapps.officialCoexistence`, que decide **só** se
 * vale a pena pedir o histórico do app à Meta (`smb_app_data`) e o que o selo
 * da tela escreve. Ela não manda mais em nada destrutivo.
 *
 * Por isso a assimetria aqui é a OPOSTA da que valia quando este campo decidia
 * o `/register`: na dúvida, assume Coexistência. Pedir o histórico de um número
 * que não está no app custa um `#131000` no log; **não** pedir o de um número
 * que está custa os 180 dias de conversa — e a janela da Meta é de 24 horas,
 * sem segunda chance.
 *
 * Só o `FINISH` explícito diz "este número não está no app do celular". Evento
 * novo que a Meta invente (`FINISH_ONLY_WABA`, `FINISH_OBO_MIGRATION` e
 * `FINISH_GRANT_ONLY_API_ACCESS` apareceram assim no v4) cai no lado que só
 * custa uma linha de log.
 */
export const ehCoexistencia = (evento?: string | null): boolean =>
  evento !== EVENTO_ONBOARDING_COMUM;

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { code, wabaId, phoneNumberId, event } = req.body;

  if (!code || !wabaId) {
    throw new AppError(
      "Dados incompletos do Embedded Signup (code e wabaId são obrigatórios).",
      400
    );
  }

  /*
   * Desde o v3 dá para concluir o fluxo SEM número (o evento é
   * `FINISH_ONLY_WABA`). O CRM não tem o que fazer com uma conexão sem número —
   * ela não envia nem recebe —, então a recusa diz exatamente isso, em vez do
   * "dados incompletos" genérico que mandava procurar defeito no navegador.
   */
  if (!phoneNumberId) {
    throw new AppError(
      "A conexão foi concluída sem número de telefone. Refaça o Embedded Signup escolhendo (ou cadastrando) o número da loja.",
      400
    );
  }

  const coexistencia = ehCoexistencia(event);

  logger.info(
    `[embedded-signup] waba ${wabaId}, número ${phoneNumberId}, ` +
      `evento "${event || "(ausente)"}" — ${
        coexistencia ? "Coexistência" : "onboarding comum"
      }; o número NÃO é registrado aqui`
  );

  try {
    const result = await EmbeddedSignupService(
      code,
      wabaId,
      phoneNumberId,
      coexistencia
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
