import { logger } from "../../utils/logger";
import {
  obterProvedorDeEmailDaEmpresa,
  registrarDiagnostico
} from "./emailProvider";
import {
  estaBloqueado,
  normalizarEmail,
  pareceEmail,
  urlDeDescadastro
} from "./EmailOptOutService";

export type MotivoFalhaEmail =
  | "endereco_invalido"
  | "descadastrado"
  | "sem_integracao"
  | "desligada"
  | "incompleta"
  | "recusado_pelo_provedor";

export interface ResultadoEnvioEmail {
  ok: boolean;
  motivo?: MotivoFalhaEmail;
  detalhe?: string;
  idExterno?: string;
}

/**
 * Manda UM e-mail pela conta da empresa.
 *
 * ## A ordem das guardas é esta, e cada uma tem um porquê
 *
 * 1. **Endereço plausível primeiro.** Abrir conexão SMTP para um endereço que
 *    é claramente lixo gasta o handshake e ainda conta como tentativa de
 *    entrega ruim no provedor — e reputação é o ativo do canal.
 * 2. **Descadastro antes de qualquer envio**, como no SMS. É LGPD, não
 *    controle de custo, e vale mesmo quando o texto muda.
 * 3. **Só então o provedor**, cuja ausência é resposta legítima e não erro.
 *
 * ## Nunca lança
 *
 * Quem chama é a régua de cobrança, lançamento a lançamento, e o job de
 * aniversário, contato a contato. Um endereço quebrado no meio de uma lista de
 * mil não pode derrubar os outros novecentos e noventa e nove — a mesma razão
 * declarada no `SendSmsService`.
 */
const SendEmailService = async ({
  companyId,
  para,
  assunto,
  texto,
  html,
  origem,
  /**
   * Quando falso, o rodapé de descadastro não é acrescentado pelo chamador.
   *
   * Existe para o e-mail TRANSACIONAL (um teste de conexão, por exemplo), que
   * não é comunicação de marketing e não deve oferecer descadastro. A guarda
   * de bloqueio continua valendo — quem pediu para sair, saiu.
   */
  comDescadastro = true
}: {
  companyId: number;
  para: string;
  assunto: string;
  texto: string;
  html?: string;
  origem?: string;
  comDescadastro?: boolean;
}): Promise<ResultadoEnvioEmail> => {
  const destino = normalizarEmail(para);

  if (!pareceEmail(destino)) {
    return { ok: false, motivo: "endereco_invalido" };
  }

  if (await estaBloqueado(destino, companyId)) {
    return { ok: false, motivo: "descadastrado" };
  }

  const { provedor, integracao, motivo, detalhe } =
    await obterProvedorDeEmailDaEmpresa(companyId);

  if (!provedor || !integracao) {
    return {
      ok: false,
      motivo: (motivo || "sem_integracao") as MotivoFalhaEmail,
      detalhe
    };
  }

  /*
   * `List-Unsubscribe` faz o Gmail e o Outlook desenharem um botão nativo de
   * cancelar inscrição. Sem ele, o único botão que o destinatário tem é o de
   * SPAM — e essa métrica derruba a entrega de todo o domínio da loja,
   * inclusive dos e-mails que não são cobrança.
   *
   * `One-Click` (RFC 8058) é o que faz o botão aparecer no Gmail em vez de
   * ficar escondido; ele exige que o link responda a POST, e a rota pública
   * aceita os dois verbos por isso.
   */
  const cabecalhos: Record<string, string> = {};

  if (comDescadastro) {
    const link = urlDeDescadastro(destino, companyId);
    cabecalhos["List-Unsubscribe"] = `<${link}>`;
    cabecalhos["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }

  const resposta = await provedor.enviar({
    para: destino,
    assunto,
    texto,
    html,
    cabecalhos
  });

  if (!resposta.ok) {
    await registrarDiagnostico(integracao, resposta.erro);

    logger.warn(
      `[email] envio para ${destino} recusado (empresa ${companyId}` +
        `${origem ? `, ${origem}` : ""}): ${resposta.erro}`
    );

    return {
      ok: false,
      motivo: "recusado_pelo_provedor",
      detalhe: resposta.erro
    };
  }

  /*
   * O sucesso vai para o log pela mesma razão do SMS em BYOA: o CRM não debita
   * nada neste caminho, então **não há linha em tabela nenhuma** dizendo que a
   * mensagem saiu. Sem isto, um "mandei e não chegou" não teria como ser
   * respondido daqui — foi exatamente o que custou uma tarde no SMS em 25/08.
   */
  await registrarDiagnostico(integracao);

  logger.info(
    `[email] enviado para ${destino} (empresa ${companyId}` +
      `${origem ? `, ${origem}` : ""})` +
      `${resposta.idExterno ? `, id ${resposta.idExterno}` : ""}`
  );

  return { ok: true, idExterno: resposta.idExterno };
};

export default SendEmailService;
