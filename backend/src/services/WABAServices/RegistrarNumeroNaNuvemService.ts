import axios from "axios";
import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";

/**
 * `POST /{phone-number-id}/register` — registra o número na Cloud API.
 *
 * ## Por que isto NÃO roda mais sozinho no Embedded Signup
 *
 * Registrar um número que está em Coexistência **desconecta o app WhatsApp
 * Business do celular do cliente**, e não tem desfazer. Numa loja que responde
 * pelo aparelho — na Tupã são 11.681 respostas pelo celular contra 15 pelo
 * CRM — isso para o atendimento.
 *
 * Até 2026-09-02 o registro era automático, decidido pelo `event` que a Meta
 * devolve no fim do Embedded Signup (`FINISH` registra, coexistência não).
 * A régua estava certa e mesmo assim foi aposentada, por causa de uma data:
 * **a Meta deprecia o Embedded Signup v2 e v3 em 15/10/2026**, e o anúncio diz
 * que o featureType de coexistência não é migrado sozinho — depois da data ele
 * "will default to the standard embedded signup flow". Ou seja, o fluxo padrão
 * passaria a rodar para todo mundo, o evento voltaria `FINISH`, e **cada
 * conexão nova derrubaria o WhatsApp do celular do cliente**, calada.
 *
 * Um automatismo que só é seguro enquanto um contrato de terceiro não muda não
 * é seguro. Hoje o registro é um ato deliberado de uma pessoa, com o aviso na
 * frente — e o custo de tê-lo tirado do automático é ZERO: as 23 conexões da
 * base são todas coexistência, e nenhuma precisou de `/register`.
 *
 * Quem chama espera o resultado, então aqui a falha **sobe**. É o oposto do
 * best-effort de antes: o registro era um passo escondido no meio do
 * onboarding, e agora é o único efeito do botão que a pessoa apertou.
 */

const GRAPH_BASE = "https://graph.facebook.com";

const getVersion = (): string => process.env.FACEBOOK_GRAPH_VERSION || "v21.0";

/**
 * O PIN de 6 dígitos que o endpoint exige. Sem verificação em duas etapas no
 * número, qualquer PIN é aceito.
 */
const getPin = (): string => process.env.FACEBOOK_REGISTER_PIN || "000000";

const RegistrarNumeroNaNuvemService = async (
  whatsapp: Whatsapp
): Promise<{ registrado: true }> => {
  if (whatsapp.channel !== "official") {
    throw new AppError(
      "Só conexão da API Oficial (Cloud API) pode ser registrada na nuvem.",
      400
    );
  }

  if (!whatsapp.officialPhoneNumberId || !whatsapp.officialAccessToken) {
    throw new AppError(
      "Esta conexão não tem número e token da Meta. Reconecte pelo Facebook antes de registrar.",
      400
    );
  }

  try {
    await axios.post(
      `${GRAPH_BASE}/${getVersion()}/${whatsapp.officialPhoneNumberId}/register`,
      { messaging_product: "whatsapp", pin: getPin() },
      {
        headers: { Authorization: `Bearer ${whatsapp.officialAccessToken}` },
        timeout: 30000
      }
    );
  } catch (err: any) {
    const metaMsg = err?.response?.data?.error?.message;

    logger.warn(
      `[register] conexão ${whatsapp.id} (número ${whatsapp.officialPhoneNumberId}) recusada pela Meta: ${
        metaMsg || err.message
      }`
    );

    /*
     * A mensagem da META vai à tela, não uma genérica: ela distingue "número
     * já registrado" de "PIN incorreto" e de "número em outra WABA", e as três
     * pedem coisas diferentes de quem está tentando.
     */
    throw new AppError(
      metaMsg || err.message || "A Meta recusou o registro do número.",
      400
    );
  }

  logger.info(
    `[register] número ${whatsapp.officialPhoneNumberId} registrado na Cloud API (conexão ${whatsapp.id})`
  );

  /*
   * O número deixou de estar em Coexistência: o app do celular não responde
   * mais por ele. Sem gravar isso, a tela seguiria oferecendo a importação do
   * histórico do app — que a Meta recusa com #131000 — e o selo continuaria
   * dizendo "Coexistência ativa" sobre um número que já migrou.
   */
  await whatsapp.update({ officialCoexistence: false });

  return { registrado: true };
};

export default RegistrarNumeroNaNuvemService;
