import Whatsapp from "../../models/Whatsapp";
import EmailIntegration from "../../models/EmailIntegration";
import { podeEnviarSms } from "../SmsServices/smsProvider";
import { camposFaltando } from "../EmailServices/emailProvider";
import { CANAIS_COM_TEMPLATE } from "../TemplateServices/EnviarTemplatePeloCanal";
import { CANAIS_DA_CAMPANHA } from "../../helpers/canaisDaCampanha";

export interface CanalDisponivel {
  channel: string;
  disponivel: boolean;
  /** o que fazer para liberar — nunca um codigo cru */
  motivo?: string;
}

/**
 * Quais canais esta empresa consegue usar numa campanha.
 *
 * **Uma pergunta, uma resposta, um lugar.** A tela de campanha ja calculou
 * isso sozinha uma vez, combinando dois campos da revenda de SMS (que saiu em
 * 2026-09-02), e o
 * resultado foi uma empresa com conta propria vendo "nao contratado". Aqui a
 * regra de cada canal vem de quem ja a tinha:
 *
 * | canal | quem responde |
 * |---|---|
 * | sms | `podeEnviarSms` |
 * | email | `camposFaltando` + o interruptor da integracao |
 * | whatsapp | existir conexao que envia template |
 *
 * O motivo importa tanto quanto o booleano: "conecte uma conta" e "falta o
 * assunto" pedem acoes diferentes, e um seletor cinza nao distingue nenhuma.
 */
const CanaisDisponiveisService = async (
  companyId: number
): Promise<CanalDisponivel[]> => {
  const resposta: Record<string, CanalDisponivel> = {};

  /* ---- WhatsApp ---- */
  const conexoes = await Whatsapp.findAll({
    where: { companyId },
    attributes: ["id", "name", "channel"]
  });

  const comTemplate = conexoes.filter(w =>
    CANAIS_COM_TEMPLATE.includes(w.channel)
  );

  resposta.whatsapp = {
    channel: "whatsapp",
    disponivel: comTemplate.length > 0,
    motivo: comTemplate.length
      ? undefined
      : conexoes.length
      ? "nenhuma conexao desta empresa envia template"
      : "nenhuma conexao de WhatsApp cadastrada"
  };

  /* ---- SMS ---- */
  const sms = await podeEnviarSms(companyId);

  resposta.sms = {
    channel: "sms",
    disponivel: sms.podeEnviar,
    motivo: sms.podeEnviar
      ? undefined
      : sms.motivo === "provedor_de_teste"
      ? "provedor de teste: nada seria enviado"
      : "conecte uma conta em Administracao > SMS"
  };

  /* ---- E-mail ---- */
  const integracao = await EmailIntegration.findOne({ where: { companyId } });

  const faltando = integracao ? camposFaltando(integracao) : [];

  resposta.email = {
    channel: "email",
    disponivel: Boolean(integracao?.active) && faltando.length === 0,
    motivo: !integracao
      ? "conecte uma conta em Cobrancas > Conta de e-mail"
      : !integracao.active
      ? "a conta de e-mail esta desligada"
      : faltando.length
      ? `falta ${faltando.join(", ")} na conta de e-mail`
      : undefined
  };

  // A ordem e a do catalogo, para a tela nao ter de saber qual vem primeiro.
  return CANAIS_DA_CAMPANHA.map(c => resposta[c]);
};

export default CanaisDisponiveisService;
