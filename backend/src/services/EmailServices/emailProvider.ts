import nodemailer from "nodemailer";

import EmailIntegration from "../../models/EmailIntegration";
import { logger } from "../../utils/logger";

/**
 * Quem entrega o e-mail. Uma interface e as implementações por trás.
 *
 * O desenho é o do `smsProvider.ts`, e pela mesma razão declarada lá: em BYOA
 * o fornecedor é **relação comercial do cliente**, não nossa. Não cabe ao CRM
 * eleger um vencedor, e trocar de provedor precisa ser uma classe nova, não
 * uma reescrita de quem chama.
 *
 * ## Não existe conta da plataforma neste canal
 *
 * O SMS tem os dois caminhos (conta do cliente e revenda) por herança: aquele
 * módulo nasceu como revenda. O e-mail nasce direto no modelo certo — **sem
 * integração ativa a empresa simplesmente não manda e-mail**, e a resposta diz
 * isso com todas as letras.
 *
 * A alternativa (cair num SMTP global da Destaque-se) foi recusada em
 * 2026-08-31: reputação de envio é por DOMÍNIO, então uma loja marcada como
 * spam derrubaria a entrega de cobrança das outras trinta — e o sintoma seria
 * silencioso, porque a mensagem é aceita pelo servidor e some na caixa de spam
 * de quem deveria pagar.
 */

export interface MensagemDeEmail {
  para: string;
  assunto: string;
  /** Sempre presente. É o que o cliente de texto puro e o leitor de tela usam. */
  texto: string;
  /** Opcional: quando vem, o e-mail sai multipart e o texto vira o fallback. */
  html?: string;
  /** `Reply-To`, quando a integração define um. */
  responderPara?: string | null;
  /**
   * Cabeçalhos extras — hoje só o `List-Unsubscribe`.
   *
   * Ele NÃO é enfeite: Gmail e Outlook desenham um botão nativo de "cancelar
   * inscrição" quando o cabeçalho existe, e é esse botão que o destinatário
   * aperta em vez de "marcar como spam". Um clique em spam pesa contra o
   * domínio da loja; um clique em descadastro não.
   */
  cabecalhos?: Record<string, string>;
}

export interface RespostaDeEnvio {
  ok: boolean;
  erro?: string;
  idExterno?: string;
}

export interface ProvedorEmail {
  nome: string;
  enviar(msg: MensagemDeEmail): Promise<RespostaDeEnvio>;
  /**
   * Prova a credencial **sem mandar mensagem para ninguém**.
   *
   * No SMTP é o handshake + AUTH do próprio nodemailer (`verify`): abre a
   * conexão, autentica e desliga. Mesmo raciocínio do "Testar" do SMS, que
   * consulta saldo em vez de disparar — o teste mais barato que prova a
   * credencial é o que não produz efeito no mundo.
   */
  verificar(): Promise<{ ok: boolean; erro?: string }>;
}

/** Catálogo para o seletor da tela. */
export const PROVEDORES_DE_EMAIL = [
  {
    key: "smtp",
    label: "SMTP (qualquer provedor)",
    ondeAchar:
      "No painel do seu provedor de e-mail, procure por SMTP ou " +
      "Configuração para clientes de e-mail. Você vai precisar do servidor, " +
      "da porta, do usuário e da senha.",
    /**
     * Os três casos que aparecem no suporte, escritos para não virar chamado.
     *
     * O do Gmail é o mais caro: a senha da conta **não funciona** ali desde
     * que o Google desligou o acesso de app menos seguro, e o erro que volta é
     * um `535 Username and Password not accepted` que não diz em lugar nenhum
     * que a saída é uma senha de app.
     */
    dicas: [
      "Gmail / Google Workspace: smtp.gmail.com, porta 587, e uma SENHA DE APP (a senha normal da conta não funciona).",
      "Outlook / Microsoft 365: smtp.office365.com, porta 587.",
      "Hospedagem comum (cPanel, Hostinger): mail.seudominio.com.br, porta 465 com SSL."
    ]
  }
];

export const acharProvedorDeEmail = (key: string) =>
  PROVEDORES_DE_EMAIL.find(p => p.key === key);

class ProvedorSmtp implements ProvedorEmail {
  nome = "smtp";

  private integracao: EmailIntegration;

  constructor(integracao: EmailIntegration) {
    this.integracao = integracao;
  }

  private transporte() {
    const { host, port, secure, username, password } = this.integracao;

    return nodemailer.createTransport({
      host,
      port: Number(port) || (secure ? 465 : 587),
      secure: Boolean(secure),
      auth: username ? { user: username, pass: password } : undefined,
      /*
       * Timeout explícito, porque o padrão do nodemailer é longo demais para
       * um job que percorre empresas em série: um SMTP fora do ar seguraria a
       * rodada inteira. Mesma lição do download de mídia do importador, onde
       * confiar no timeout padrão do socket travou o processo sem erro.
       */
      connectionTimeout: 15000,
      greetingTimeout: 10000,
      socketTimeout: 20000
    } as any);
  }

  /** "Ótica Ipês - Financeiro" &lt;financeiro@otica.com.br&gt; */
  private remetente(): string {
    const { fromName, fromEmail, username } = this.integracao;
    const endereco = fromEmail || username;
    return fromName ? `"${fromName}" <${endereco}>` : endereco;
  }

  async enviar(msg: MensagemDeEmail): Promise<RespostaDeEnvio> {
    try {
      const info = await this.transporte().sendMail({
        from: this.remetente(),
        to: msg.para,
        subject: msg.assunto,
        text: msg.texto,
        html: msg.html,
        replyTo: msg.responderPara || this.integracao.replyTo || undefined,
        headers: msg.cabecalhos
      });

      return { ok: true, idExterno: info?.messageId };
    } catch (err: any) {
      return { ok: false, erro: traduzirErroSmtp(err) };
    }
  }

  async verificar(): Promise<{ ok: boolean; erro?: string }> {
    try {
      await this.transporte().verify();
      return { ok: true };
    } catch (err: any) {
      return { ok: false, erro: traduzirErroSmtp(err) };
    }
  }
}

/**
 * O erro do SMTP em português, e apontando para a correção.
 *
 * O erro cru do nodemailer é técnico e manda olhar o lugar errado: um
 * `535 Username and Password not accepted` do Gmail lê como "a senha está
 * errada" quando a senha está certa e o que falta é uma senha de APP. Mesma
 * ideia do `motivoDaFalhaNoEnvio`, que traduz a recusa da Meta em vez de
 * devolver o genérico "verifique a página de conexões".
 *
 * Código desconhecido volta com a mensagem do próprio servidor — específica,
 * ainda que em inglês. Inventar uma frase genérica seria pior.
 */
export const traduzirErroSmtp = (err: any): string => {
  const codigo = String(err?.code || "");
  const resposta = String(err?.response || err?.message || "");

  if (codigo === "EAUTH" || /535|534|Username and Password/i.test(resposta)) {
    return (
      "O servidor recusou o usuário e a senha. No Gmail e no Google " +
      "Workspace é preciso usar uma SENHA DE APP — a senha normal da conta " +
      "não funciona por SMTP."
    );
  }

  if (codigo === "ECONNECTION" || codigo === "ESOCKET") {
    return (
      "Não foi possível conectar ao servidor. Confira o endereço e a porta " +
      "(465 com SSL, 587 sem)."
    );
  }

  if (codigo === "ETIMEDOUT" || codigo === "ECONNRESET") {
    return "O servidor não respondeu a tempo. Confira o endereço e a porta.";
  }

  if (codigo === "EENVELOPE" || /550|553|Recipient|relay/i.test(resposta)) {
    return (
      "O servidor recusou o destinatário ou o remetente. Confira se o " +
      "e-mail de envio pertence mesmo a esta conta."
    );
  }

  return resposta || "Falha desconhecida ao enviar o e-mail.";
};

export const montarProvedorDeEmail = (
  integracao: EmailIntegration
): ProvedorEmail => {
  // Só há SMTP hoje. O `switch` existe para o dia em que houver outro, e é por
  // ele que a classe nova entra sem tocar em quem chama.
  switch (integracao.provider) {
    case "smtp":
    default:
      return new ProvedorSmtp(integracao);
  }
};

export type MotivoSemEmail = "sem_integracao" | "desligada" | "incompleta";

export interface ProvedorDaEmpresa {
  provedor?: ProvedorEmail;
  integracao?: EmailIntegration;
  motivo?: MotivoSemEmail;
  /** A frase que vai para a tela quando não dá para enviar. */
  detalhe?: string;
}

/**
 * Quem envia o e-mail desta empresa.
 *
 * Sem integração **não envia** — e a resposta separa os três casos, porque
 * eles pedem ações diferentes: conectar a conta, ligar o interruptor, ou
 * completar o cadastro. Um "falhou" genérico faria a loja procurar problema no
 * servidor de e-mail quando o que falta é um clique. Mesma régua da rota de
 * públicos da Meta, que devolve `{publicos, motivo}` em vez de 500.
 */
export const obterProvedorDeEmailDaEmpresa = async (
  companyId: number
): Promise<ProvedorDaEmpresa> => {
  const integracao = await EmailIntegration.findOne({ where: { companyId } });

  if (!integracao) {
    return {
      motivo: "sem_integracao",
      detalhe:
        "Nenhuma conta de e-mail conectada. Conecte em Configurações › E-mail."
    };
  }

  if (!integracao.active) {
    return {
      motivo: "desligada",
      detalhe: "A conta de e-mail desta empresa está desligada."
    };
  }

  if (!integracao.host || !(integracao.fromEmail || integracao.username)) {
    return {
      motivo: "incompleta",
      detalhe:
        "A conta de e-mail está incompleta: falta o servidor ou o endereço de envio."
    };
  }

  return { provedor: montarProvedorDeEmail(integracao), integracao };
};

/**
 * Guarda o resultado da última tentativa, para a tela responder "está
 * funcionando?" sem ninguém abrir log de container.
 *
 * Nunca lança: gravar o diagnóstico é conveniência, e falhar nisso não pode
 * derrubar um envio que já aconteceu.
 */
export const registrarDiagnostico = async (
  integracao: EmailIntegration,
  erro?: string
): Promise<void> => {
  try {
    await integracao.update({
      lastError: erro || null,
      lastCheckedAt: new Date()
    } as any);
  } catch (err: any) {
    logger.warn(`[email] falha ao gravar diagnostico: ${err.message}`);
  }
};
