import { contarSms } from "../../helpers/smsSegments";
import { logger } from "../../utils/logger";
import { obterProvedorDaEmpresa } from "./smsProvider";
import { estaBloqueado, normalizar } from "./SmsOptOutService";
import { celularComNonoDigito } from "../../helpers/numeroBrasileiro";
import RegistrarEnvioDeSmsService from "./RegistrarEnvioDeSmsService";

export type MotivoFalhaSms =
  | "numero_invalido"
  | "descadastrado"
  | "sem_conta"
  // Passou do teto de caracteres do provedor. É recusa NOSSA, antes da
  // chamada — por isso não é `recusado_pelo_provedor`: quem lê o motivo
  // precisa saber que o conserto é encurtar o texto, e não olhar a conta.
  | "texto_longo"
  | "recusado_pelo_provedor";

export interface ResultadoEnvioSms {
  ok: boolean;
  motivo?: MotivoFalhaSms;
  detalhe?: string;
  segmentos: number;
  idExterno?: string;
}

/**
 * Manda UM SMS, sempre pela conta do PRÓPRIO cliente.
 *
 * ## A revenda saiu em 2026-09-02
 *
 * Havia um segundo caminho: a conta no provedor era da Destaque-se e cada
 * empresa tinha um saldo em "segmentos" que ela liberava. Esse caminho debitava
 * antes de enviar, estornava se o provedor recusasse, e tinha teto diário para
 * proteger a reputação da conta MASTER.
 *
 * Ele deixou de poder ser abastecido em 2026-08-25, quando o "Liberar crédito"
 * saiu — e o que sobrou era pior do que código morto. Sem conta própria, a
 * empresa caía nas credenciais da plataforma, que em produção eram
 * `SMS_PROVIDER=simulado`: o débito passava, o provedor de teste devolvia
 * SUCESSO, e **nenhum telefone tocava**. A campanha marcaria os contatos como
 * entregues. É a falha mais cara possível aqui, porque parece que deu certo.
 *
 * Hoje, sem conta conectada, não há envio: `sem_conta`, dito com esse nome.
 * Antes a mesma empresa recebia "sem saldo", que manda procurar dinheiro
 * quando o que falta é conectar a conta.
 *
 * ## A ordem importa, e é esta
 *
 * 1. **Descadastro primeiro**, antes inclusive de contar segmento. Não é
 *    controle financeiro — é exigência da Anatel e da LGPD, e por isso
 *    sobreviveu inteiro à remoção da revenda.
 * 2. **Conta do cliente**, ou não há por onde enviar.
 * 3. **Registro do que saiu**, que é o único rastro: no BYOA o CRM não debita
 *    nada, então não há linha em `SmsTransactions` para consultar depois.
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
  /** aparece no registro de envio; distingue o avulso da campanha */
  origem?: string;
}): Promise<ResultadoEnvioSms> => {
  const limpo = normalizar(numero);

  // Celular brasileiro com DDI tem 12 ou 13 dígitos (55 + DDD + 8 ou 9).
  // Abaixo de 10 não é telefone; o provedor recusaria e ainda cobraria a
  // tentativa em alguns contratos.
  if (limpo.length < 10) {
    return { ok: false, motivo: "numero_invalido", segmentos: 0 };
  }

  // O contato guarda o celular como o WhatsApp entregou — em vários DDDs sem
  // o 9 — e a operadora de SMS só aceita o número com ele. O descadastro é
  // conferido nas duas grafias: ele pode ter sido gravado em qualquer uma.
  const destino = celularComNonoDigito(limpo);

  if (
    (await estaBloqueado(limpo, companyId)) ||
    (destino !== limpo && (await estaBloqueado(destino, companyId)))
  ) {
    return { ok: false, motivo: "descadastrado", segmentos: 0 };
  }

  const contagem = contarSms(texto);

  if (contagem.segmentos === 0) {
    return { ok: false, motivo: "numero_invalido", detalhe: "mensagem vazia", segmentos: 0 };
  }

  const conta = await obterProvedorDaEmpresa(companyId);

  /*
   * Sem conta conectada não há envio, e a recusa é ANTES de qualquer chamada.
   *
   * Este é o ramo que a revenda ocupava. Deixá-lo cair num provedor padrão
   * devolveria o defeito que a remoção veio fechar: o provedor de teste
   * responde `ok: true` sem mandar nada.
   */
  if (!conta) {
    return {
      ok: false,
      motivo: "sem_conta",
      segmentos: contagem.segmentos
    };
  }

  const { provedor, senderName } = conta;

  /*
   * O teto de caracteres do PROVEDOR, conferido antes de gastar a chamada.
   *
   * Não é o tamanho do segmento: segmento é cobrança, e mensagem de dois
   * segmentos é normal. O Dizparos simplesmente RECUSA acima de 159
   * caracteres — e quem escreve não tem como adivinhar isso olhando um
   * contador que fala de segmentos.
   *
   * Medido em 2026-09-25: 14 SMS de uma empresa foram recusados assim entre
   * 15/09 e 25/09 (automação de follow-up e régua de cobrança), todos com o
   * mesmo texto de 163 caracteres, e o que ficou gravado foi a frase genérica
   * do provedor — "No valid messages found" —, que não diz o que corrigir.
   *
   * A recusa aqui é ANTES do envio de propósito: ela não vira linha em
   * `SmsMessages` (a régua daquela tabela é "chegou ao provedor") e devolve o
   * motivo com o número na frente, para a frase servir a quem escreveu.
   */
  const teto = provedor.limiteDeCaracteres;
  if (teto && texto.length > teto) {
    logger.warn(
      `[sms] texto de ${texto.length} caracteres recusado antes do envio:` +
        ` ${provedor.nome} aceita no máximo ${teto} (empresa ${companyId})`
    );

    return {
      ok: false,
      motivo: "texto_longo",
      detalhe:
        `A mensagem tem ${texto.length} caracteres e o provedor ` +
        `${provedor.nome} aceita no máximo ${teto}. Encurte o texto.`,
      segmentos: contagem.segmentos
    };
  }

  const resposta = await provedor.enviar({
    numero: destino,
    texto,
    remetente: senderName
  });

  if (!resposta.ok) {
    logger.warn(
      `[sms] envio para ${destino} recusado por ${provedor.nome}: ${resposta.erro}`
    );

    /*
     * A recusa DO PROVEDOR também vira linha, e as barradas antes dele não.
     *
     * A régua é "chegou ao provedor": número curto, descadastro e falta de
     * conta nunca saíram daqui e já têm caminho próprio. Uma recusa como
     * lista negra ou ANATEL inválida, não — ela é a resposta do provedor à
     * pergunta "por que o cliente não recebeu?", e é exatamente ela que
     * alguém vem procurar depois.
     */
    await RegistrarEnvioDeSmsService({
      companyId,
      provider: provedor.nome,
      numero: destino,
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
   * A conta é do cliente e o CRM não debita nada, então **não há linha em
   * `SmsTransactions`** — e até 2026-08-25 o código só registrava falha. O
   * resultado apareceu no primeiro problema real: uma mensagem cobrada pela
   * Comtele e não entregue, sem como saber daqui quantas tinham saído nem a
   * que horas. O único rastro possível é este.
   */
  logger.info(
    `[sms] enviado para ${destino} por ${provedor.nome}` +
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
   * falha de envio — o atendente reenviaria, mandando duas.
   */
  await RegistrarEnvioDeSmsService({
    companyId,
    provider: provedor.nome,
    numero: destino,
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
