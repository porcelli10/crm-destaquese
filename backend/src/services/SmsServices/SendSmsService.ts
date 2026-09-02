import { contarSms } from "../../helpers/smsSegments";
import { logger } from "../../utils/logger";
import { obterProvedorDaEmpresa } from "./smsProvider";
import { debitar, estornar, obterOuCriarSaldo } from "./SmsBalanceService";
import { estaBloqueado, normalizar } from "./SmsOptOutService";
import RegistrarEnvioDeSmsService from "./RegistrarEnvioDeSmsService";

export type MotivoFalhaSms =
  | "numero_invalido"
  | "descadastrado"
  | "sem_saldo"
  | "limite_diario"
  | "desligado"
  | "recusado_pelo_provedor";

export interface ResultadoEnvioSms {
  ok: boolean;
  motivo?: MotivoFalhaSms;
  detalhe?: string;
  segmentos: number;
  idExterno?: string;
}

/**
 * Manda UM SMS.
 *
 * ## São dois caminhos, e o do cliente não passa pelo nosso saldo
 *
 * | | |
 * |---|---|
 * | **Conta do cliente** (BYOA) | envia com a credencial dele; o CRM não mede nada |
 * | **Conta da plataforma** (revenda) | debita segmentos antes, estorna se recusar |
 *
 * ## Na revenda, a ordem importa, e é esta
 *
 * 1. **Descadastro primeiro.** Antes de qualquer coisa, inclusive de contar
 *    segmento — número bloqueado não pode nem ser cobrado. Vale nos DOIS
 *    caminhos: é exigência da Anatel e da LGPD, não controle financeiro.
 * 2. **Débito antes do envio.** Debitar depois perderia dinheiro em toda
 *    falha de rede: o provedor entrega, a resposta se perde, e ninguém cobra.
 * 3. **Estorno se o provedor recusar.** Sem isso o cliente pagaria por
 *    mensagem que não saiu, e não teria como perceber.
 *
 * Nunca lança: quem chama é o disparador de campanha, contato a contato, e um
 * número inválido no meio de uma lista de mil não pode derrubar os outros
 * novecentos e noventa e nove.
 */
const SendSmsService = async ({
  companyId,
  numero,
  texto,
  campaignId,
  origem
}: {
  companyId: number;
  numero: string;
  texto: string;
  campaignId?: number | null;
  /** aparece no extrato; usado pelo envio avulso para se distinguir da campanha */
  origem?: string;
}): Promise<ResultadoEnvioSms> => {
  const limpo = normalizar(numero);

  // Celular brasileiro com DDI tem 12 ou 13 dígitos (55 + DDD + 8 ou 9).
  // Abaixo de 10 não é telefone; o provedor recusaria e ainda cobraria a
  // tentativa em alguns contratos.
  if (limpo.length < 10) {
    return { ok: false, motivo: "numero_invalido", segmentos: 0 };
  }

  if (await estaBloqueado(limpo, companyId)) {
    return { ok: false, motivo: "descadastrado", segmentos: 0 };
  }

  const contagem = contarSms(texto);

  if (contagem.segmentos === 0) {
    return { ok: false, motivo: "numero_invalido", detalhe: "mensagem vazia", segmentos: 0 };
  }

  const descricao = `SMS para ${limpo}${
    campaignId ? ` (campanha ${campaignId})` : origem ? ` (${origem})` : ""
  }`;

  const { provedor, contaDoCliente, senderName } =
    await obterProvedorDaEmpresa(companyId);

  /*
   * ## Conta do CLIENTE não é medida por nós
   *
   * No modelo BYOA a empresa contratou o provedor e paga direto a ele: quem
   * controla saldo é o provedor. Debitar segmentos aqui bloquearia envio que
   * o cliente **já pagou**, e o teto diário perde o sentido junto — ele
   * existe, textualmente, para proteger a conta MASTER da Destaque-se, que
   * neste caminho não está em jogo. A reputação do remetente é dele.
   *
   * O descadastro NÃO entra nesta ressalva e já foi conferido lá em cima: é
   * exigência da Anatel e da LGPD, não controle financeiro.
   */
  if (!contaDoCliente) {
    const debito = await debitar({
      companyId,
      segments: contagem.segmentos,
      description: descricao,
      campaignId
    });

    if (!debito.ok) {
      return {
        ok: false,
        motivo: debito.motivo as MotivoFalhaSms,
        segmentos: contagem.segmentos
      };
    }
  }

  /*
   * O remetente da integração vence o de `SmsBalances`: com conta própria, o
   * alfanumérico é o que o CLIENTE homologou no provedor dele. Sem integração,
   * segue o da revenda.
   */
  let remetente = senderName;

  if (!contaDoCliente) {
    const saldo = await obterOuCriarSaldo(companyId);
    remetente = saldo.senderName;
  }

  const resposta = await provedor.enviar({
    numero: limpo,
    texto,
    remetente
  });

  if (!resposta.ok) {
    // Só há o que estornar quando houve débito — na conta do cliente o CRM
    // não movimentou saldo nenhum.
    if (!contaDoCliente) {
      await estornar({
        companyId,
        segments: contagem.segmentos,
        description: `estorno — ${descricao}: ${resposta.erro}`,
        campaignId
      });
    }

    logger.warn(
      `[sms] envio para ${limpo} recusado por ${provedor.nome}: ${resposta.erro}`
    );

    /*
     * A recusa DO PROVEDOR também vira linha, e as barradas antes dele não.
     *
     * A régua é "chegou ao provedor": número curto, descadastro e falta de
     * saldo nunca saíram daqui e já têm caminho próprio. Uma recusa como
     * lista negra ou ANATEL inválida, não — ela é a resposta do provedor à
     * pergunta "por que o cliente não recebeu?", e é exatamente ela que
     * alguém vem procurar depois.
     */
    await RegistrarEnvioDeSmsService({
      companyId,
      provider: provedor.nome,
      numero: limpo,
      texto,
      segmentos: contagem.segmentos,
      status: "rejeitado",
      statusDetail: resposta.erro,
      campaignId,
      origem
    });

    return {
      ok: false,
      motivo: "recusado_pelo_provedor",
      detalhe: resposta.erro,
      segmentos: contagem.segmentos
    };
  }

  /*
   * O envio BEM-SUCEDIDO também vai para o log, e isso não é ruído.
   *
   * Na conta do cliente (BYOA) o CRM não debita nada, então **não há linha em
   * `SmsTransactions`** — e até 2026-08-25 o código só registrava falha. O
   * resultado apareceu no primeiro problema real: uma mensagem cobrada pela
   * Comtele e não entregue, sem como saber daqui quantas tinham saído nem a
   * que horas. O único rastro possível é este.
   */
  logger.info(
    `[sms] enviado para ${limpo} por ${provedor.nome}` +
      `${contaDoCliente ? " (conta do cliente)" : " (conta da plataforma)"}` +
      ` — ${contagem.segmentos} segmento(s), empresa ${companyId}` +
      `${resposta.idExterno ? `, id ${resposta.idExterno}` : ""}`
  );

  /*
   * E vira LINHA, que é o que o log não é: ele some.
   *
   * É esta linha que o webhook de status do provedor vai encontrar depois —
   * o Dizparos não tem endpoint para perguntar "o que saiu ontem?", só
   * devolve evento. Sem gravar aqui, o evento chega e não tem onde pousar.
   *
   * Nunca lança: a mensagem já saiu, e um erro ao ANOTAR não pode virar
   * falha de envio — a campanha estornaria saldo e o atendente reenviaria.
   */
  await RegistrarEnvioDeSmsService({
    companyId,
    provider: provedor.nome,
    numero: limpo,
    texto,
    segmentos: contagem.segmentos,
    reference: resposta.idExterno,
    campaignId,
    origem
  });

  return {
    ok: true,
    segmentos: contagem.segmentos,
    idExterno: resposta.idExterno
  };
};

export default SendSmsService;
