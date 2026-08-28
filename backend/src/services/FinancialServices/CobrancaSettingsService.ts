import Setting from "../../models/Setting";
import {
  CHAVE_MENSAGEM_DE_COBRANCA,
  MENSAGEM_PADRAO,
  lerModeloDeCobranca
} from "../../helpers/mensagemDeCobranca";

/**
 * O modelo de mensagem da cobrança, por empresa.
 *
 * Mora em `Settings` como o `serviceOrderNotifications`, e pelo mesmo motivo:
 * é uma configuração que se toca uma vez, não um cadastro. A coluna `value` é
 * TEXT e cabe.
 *
 * **Não é segredo**, então `Settings` serve. O que não pode morar ali é
 * credencial — `GET /settings` devolve tudo para qualquer usuário logado, e foi
 * por isso que o token do SMS, o do Minha Loja Conectada e a URL do agente
 * ganharam tabela própria.
 */

export const obterMensagemDeCobranca = async (
  companyId: number
): Promise<string> => {
  const setting = await Setting.findOne({
    where: { companyId, key: CHAVE_MENSAGEM_DE_COBRANCA }
  });

  return lerModeloDeCobranca(setting?.value);
};

export const salvarMensagemDeCobranca = async (
  companyId: number,
  mensagem: string
): Promise<string> => {
  /*
   * Texto em branco RESTAURA o padrão em vez de gravar vazio. Gravar vazio
   * deixaria a loja com uma cobrança sem corpo — recusada pelo provedor de SMS
   * e um balão em branco no WhatsApp —, e o caminho de volta seria digitar o
   * padrão de novo à mão, que ninguém tem.
   */
  const valor = lerModeloDeCobranca(mensagem);

  const [setting] = await Setting.findOrCreate({
    where: { companyId, key: CHAVE_MENSAGEM_DE_COBRANCA },
    defaults: {
      companyId,
      key: CHAVE_MENSAGEM_DE_COBRANCA,
      value: valor
    } as any
  });

  if (setting.value !== valor) await setting.update({ value: valor });

  return valor;
};

export { MENSAGEM_PADRAO };
