import axios from "axios";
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
 * O e-mail nasce direto no modelo certo — **sem integração ativa a empresa
 * simplesmente não manda e-mail**, e a resposta diz isso com todas as letras.
 *
 * O SMS levou mais tempo para chegar aqui: aquele módulo nasceu como revenda e
 * carregou os dois caminhos até 2026-09-02, quando o da plataforma saiu.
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

export interface ResultadoDaVerificacao {
  ok: boolean;
  erro?: string;
  /**
   * Credencial boa, mas com algo que ainda vai impedir a entrega.
   *
   * Existe por causa do Resend: a chave pode estar perfeita e **nenhum domínio
   * verificado**, e aí o envio como `financeiro@sualoja.com.br` é recusado na
   * hora do disparo — longe de quem clicou em Testar e viu um "ok" verde. Um
   * teste que responde ok e deixa o envio falhar depois é pior do que não ter
   * teste.
   */
  aviso?: string;
}

export interface ProvedorEmail {
  nome: string;
  enviar(msg: MensagemDeEmail): Promise<RespostaDeEnvio>;
  /**
   * Prova a credencial **sem mandar mensagem para ninguém**.
   *
   * No SMTP é o handshake + AUTH do próprio nodemailer (`verify`): abre a
   * conexão, autentica e desliga. No Resend é listar os domínios. Mesmo
   * raciocínio do "Testar" do SMS, que consulta saldo em vez de disparar — o
   * teste mais barato que prova a credencial é o que não produz efeito no
   * mundo.
   */
  verificar(): Promise<ResultadoDaVerificacao>;
}

/**
 * Catálogo para o seletor da tela.
 *
 * `campos` diz à tela o que desenhar, e é o que evita um formulário com cinco
 * caixas de SMTP em cima de um provedor que só quer uma chave. Acrescentar
 * provedor é uma entrada aqui + uma classe abaixo; a tela e a validação leem
 * daqui e não precisam saber quantos provedores existem.
 */
/**
 * O que o preset do Gmail preenche por baixo.
 *
 * Mora no SERVIDOR, e não no formulário: regra que vive só no navegador não é
 * regra — bastaria uma aba com bundle antigo para gravar uma integração
 * "gmail" sem servidor, e ela falharia na conexão sem dizer por quê.
 *
 * **587 com STARTTLS, e não 465** — provado contra o Google em 2026-09-01, de
 * dentro do container de produção: as três portas (587, 465 e 25) abrem a
 * partir da VPS e a autenticação passa na 587, que é o caminho exato que este
 * preset toma.
 *
 * A medição pegou de passagem uma armadilha que não é do CRM e vai confundir
 * quem for diagnosticar: **na máquina do escritório a 587 levou ECONNRESET
 * reprodutível, com a 465 abrindo normalmente** — provedor ou antivírus
 * fechando a porta de submissão, o que é comum em rede doméstica. Não afeta o
 * envio, que sai sempre do servidor; afeta quem testar a mesma credencial do
 * próprio computador e concluir que a senha está errada.
 *
 * **A senha de app com os espaços que o Google mostra é ACEITA** — testadas as
 * duas grafias, com e sem espaço, e as duas autenticam. Não há por que tirar
 * os espaços do meio: o `.trim()` da gravação já cobre a sobra de um colar
 * desastrado, e um `replace` a mais inventaria uma regra que o Google não tem.
 */
export const PRESET_GMAIL = {
  host: "smtp.gmail.com",
  port: 587,
  secure: false
};

export const PROVEDORES_DE_EMAIL = [
  {
    key: "gmail",
    label: "Gmail / Google Workspace (o mais simples)",
    /**
     * Primeiro na lista, e é um PRESET do SMTP — não um provedor novo. A
     * classe é a mesma (`ProvedorSmtp`); o que muda é que servidor, porta e
     * segurança saem do `PRESET_GMAIL` em vez de serem digitados. São três
     * campos que ninguém sabe de cabeça e que, errados, produzem um erro de
     * handshake que não diz o que fazer.
     *
     * Ele existe porque a maioria das lojas daqui usa Gmail, e porque um
     * endereço `@gmail.com` **só pode ser enviado pelos servidores do
     * Google**: é o SPF do gmail.com que decide isso, e ele não autoriza nem
     * o Resend nem o SMTP da hospedagem. As duas integrações que existiam em
     * 2026-08-31 estavam exatamente nesse beco — Resend com remetente
     * `@gmail.com`, recusado por domínio não verificado.
     *
     * ## Por que ele NÃO pede o remetente
     *
     * O Gmail reescreve o `From` que não bate com a conta autenticada. Um
     * campo "enviar como" aqui aceitaria `financeiro@sualoja.com.br`,
     * gravaria sem reclamar, e o cliente receberia do `@gmail.com` mesmo
     * assim — a loja acreditando ter mandado de outro endereço. Sem o campo,
     * o remetente é o próprio usuário, que é o único que o Google honra.
     *
     * Quem tem alias configurado no "Enviar e-mail como" do Gmail continua
     * atendido pelo SMTP genérico, que oferece o campo.
     */
    campos: ["usuario", "credencial"],
    site: "https://myaccount.google.com/apppasswords",
    siteRotulo: "Criar senha de app no Google",
    /**
     * A mesma página, mas passando pelo seletor de conta do Google.
     *
     * O `{conta}` é trocado pela tela quando o campo do endereço está
     * preenchido. Existe porque abrir `myaccount.google.com` direto cai na
     * conta **padrão do navegador**, que é a que já está logada — e quem tem
     * duas contas Google gera a senha de app na conta errada, cola no CRM, e
     * leva um 535 que diz que a senha está errada. Foi exatamente a confusão
     * de 2026-09-01.
     *
     * Sem conta preenchida, vale o `site` puro: mandar para o seletor sem
     * dizer quem escolher não ajuda ninguém.
     */
    siteComConta:
      "https://accounts.google.com/AccountChooser?Email={conta}" +
      "&continue=https://myaccount.google.com/apppasswords",
    ondeAchar:
      "Na conta Google: ligue a verificação em duas etapas, depois vá em " +
      "myaccount.google.com/apppasswords, crie uma senha de app e copie os " +
      "16 caracteres.",
    /**
     * As quatro que viram chamado, e a ordem é a do estrago.
     *
     * A segunda é a que trava todo mundo: sem a verificação em duas etapas o
     * menu de senhas de app **não existe** na conta, e a pessoa procura por
     * uma tela que não está lá.
     */
    dicas: [
      "A senha da conta NÃO funciona aqui — tem de ser uma senha de app.",
      "Pode colar com os espaços, do jeito que o Google mostra.",
      "Sem a verificação em duas etapas ligada, o menu de senhas de app nem aparece na conta Google.",
      "Trocar a senha da conta Google revoga a senha de app, e o envio para sem ninguém ter mexido no CRM. É o primeiro palpite quando parar sozinho.",
      "Gmail comum entrega cerca de 500 destinatários por dia; Google Workspace, cerca de 2.000. Passando disso a conta é bloqueada por 24h."
    ]
  },
  {
    key: "resend",
    label: "Resend (só uma chave de API)",
    /**
     * Primeiro na lista de propósito: é o caminho mais curto para quem não
     * tem e-mail configurado em lugar nenhum — uma chave, sem servidor, sem
     * porta, sem a armadilha da senha de app do Gmail.
     */
    campos: ["credencial", "remetente"],
    site: "https://resend.com/",
    siteRotulo: "Abrir o Resend",
    ondeAchar:
      "Crie a conta em resend.com, vá em API Keys e crie uma chave com " +
      "permissão de envio. Ela começa com re_.",
    dicas: [
      "Para enviar do SEU domínio (financeiro@sualoja.com.br), verifique o domínio em Domains — o Resend mostra os registros de DNS para cadastrar.",
      "SEM domínio verificado o Resend só entrega para o e-mail DA SUA CONTA — não sai para cliente nenhum. Serve para testar, não para operar.",
      "Se você não tem domínio para verificar, use SMTP: qualquer caixa de e-mail que já exista serve.",
      "O plano gratuito cobre 3.000 e-mails por mês (100 por dia)."
    ]
  },
  {
    key: "smtp",
    label: "SMTP (a conta de e-mail que você já tem)",
    /**
     * Continua existindo, e não é legado: a maioria das lojas brasileiras já
     * tem e-mail na hospedagem (cPanel, Hostinger), e ali o SMTP é MENOS
     * trabalho que verificar domínio por DNS no Resend.
     */
    campos: ["servidor", "porta", "seguranca", "usuario", "credencial", "remetente"],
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

/**
 * Resend: uma chave de API, e nada de servidor, porta ou STARTTLS.
 *
 * É o caminho para quem não tem e-mail configurado em lugar nenhum. O preço,
 * e a tela diz isso: enviar do domínio da loja exige **verificar o domínio por
 * DNS**.
 *
 * ## Sem domínio verificado ele não serve para operar, e não é só estética
 *
 * A frase daqui dizia que "o único endereço que sai é `onboarding@resend.dev`",
 * o que dá a entender que o e-mail SAI e o cliente apenas estranha o
 * remetente. Está errado, e o erro é caro: numa conta sem domínio verificado o
 * Resend **só entrega para o e-mail da própria conta** — o endereço com que a
 * pessoa se cadastrou. Para qualquer outro destinatário ele recusa.
 *
 * Quem lesse a frase antiga concluiria "tudo bem, aceito o remetente esquisito"
 * e ligaria a régua de cobrança achando que ela está escrevendo aos clientes.
 * Ela não estaria, e o silêncio não acusa em lugar nenhum.
 *
 * Por isso o `verificar()` abaixo lista os domínios: é o que transforma essa
 * descoberta num aviso ANTES do primeiro disparo, em vez de depois.
 *
 * A credencial mora na mesma coluna `password` do SMTP — ver o comentário lá
 * embaixo em `credencialDe`.
 */
class ProvedorResend implements ProvedorEmail {
  nome = "resend";

  private integracao: EmailIntegration;

  constructor(integracao: EmailIntegration) {
    this.integracao = integracao;
  }

  private remetente(): string {
    const { fromName, fromEmail } = this.integracao;
    return fromName ? `${fromName} <${fromEmail}>` : fromEmail;
  }

  async enviar(msg: MensagemDeEmail): Promise<RespostaDeEnvio> {
    try {
      const { data } = await axios.post(
        "https://api.resend.com/emails",
        {
          from: this.remetente(),
          to: [msg.para],
          subject: msg.assunto,
          text: msg.texto,
          html: msg.html,
          /*
           * `reply_to`, com underline: a API do Resend não é camelCase aqui, e
           * um `replyTo` seria ACEITO e ignorado — a resposta do cliente
           * voltaria para a caixa de disparo, que muitas lojas não leem.
           */
          reply_to: msg.responderPara || this.integracao.replyTo || undefined,
          headers: msg.cabecalhos
        },
        {
          headers: {
            Authorization: `Bearer ${this.integracao.password}`,
            "Content-Type": "application/json"
          },
          timeout: 20000
        }
      );

      return { ok: true, idExterno: data?.id };
    } catch (err: any) {
      return { ok: false, erro: traduzirErroResend(err) };
    }
  }

  /**
   * Lista os domínios. Não manda e-mail para ninguém e não gasta cota.
   *
   * Além de provar a chave, é o único jeito de descobrir ANTES do disparo que
   * o domínio do remetente não está verificado — a falha mais provável deste
   * provedor, e a que sem isto só apareceria no primeiro envio real.
   */
  async verificar(): Promise<ResultadoDaVerificacao> {
    try {
      const { data } = await axios.get("https://api.resend.com/domains", {
        headers: { Authorization: `Bearer ${this.integracao.password}` },
        timeout: 15000
      });

      const dominios: any[] = data?.data || [];
      const remetente = String(this.integracao.fromEmail || "");
      const dominioDoRemetente = remetente.split("@")[1]?.toLowerCase() || "";

      const verificado = dominios.find(
        d =>
          String(d?.name || "").toLowerCase() === dominioDoRemetente &&
          d?.status === "verified"
      );

      if (dominioDoRemetente && !verificado) {
        const conhecidos = dominios
          .filter(d => d?.status === "verified")
          .map(d => d?.name)
          .filter(Boolean);

        return {
          ok: true,
          aviso:
            `A chave funciona, mas o domínio "${dominioDoRemetente}" não está ` +
            `verificado no Resend, então o envio vai ser recusado. ` +
            (conhecidos.length
              ? `Verificados nesta conta: ${conhecidos.join(", ")}.`
              : "Nenhum domínio verificado ainda — cadastre em Domains, no painel do Resend.")
        };
      }

      return { ok: true };
    } catch (err: any) {
      return { ok: false, erro: traduzirErroResend(err) };
    }
  }
}

/**
 * O erro do Resend em português.
 *
 * Mesma ideia da tradução do SMTP: o 403 de domínio não verificado é a recusa
 * mais provável aqui, e a mensagem crua não diz que a saída é cadastrar DNS.
 */
export const traduzirErroResend = (err: any): string => {
  const status = err?.response?.status;
  const corpo = err?.response?.data;
  const msg = String(corpo?.message || corpo?.error || err?.message || "");

  if (status === 401 || status === 403) {
    if (/domain|verif/i.test(msg)) {
      return (
        "O Resend recusou o remetente: o domínio não está verificado. " +
        "Cadastre-o em Domains, no painel do Resend, e adicione os registros " +
        "de DNS que ele indicar."
      );
    }

    return "O Resend recusou a chave de API. Confira se ela começa com re_ e se não foi revogada.";
  }

  if (status === 422) {
    return `O Resend recusou a mensagem: ${msg || "dados inválidos"}.`;
  }

  if (status === 429) {
    return "Limite de envio do Resend atingido. Tente mais tarde ou revise o plano da conta.";
  }

  if (err?.code === "ECONNABORTED" || err?.code === "ETIMEDOUT") {
    return "O Resend não respondeu a tempo.";
  }

  return msg || "Falha desconhecida ao enviar pelo Resend.";
};

export const montarProvedorDeEmail = (
  integracao: EmailIntegration
): ProvedorEmail => {
  /*
   * Acrescentar provedor é uma entrada no catálogo + uma classe + um `case`.
   * Quem chama (`SendEmailService`, o "Testar" da tela) não muda.
   */
  switch (integracao.provider) {
    case "resend":
      return new ProvedorResend(integracao);
    /*
     * O Gmail não ganha classe própria: ele É o SMTP, com servidor e porta
     * decididos pelo PRESET_GMAIL na gravação. Uma classe só para ele
     * duplicaria `transporte()`, `remetente()` e a tradução de erro — e as
     * duas divergiriam justamente no 535, que é o erro que mais aparece aqui.
     */
    case "gmail":
    case "smtp":
    default:
      return new ProvedorSmtp(integracao);
  }
};

/**
 * Que campos este provedor precisa. A tela e a validação leem daqui.
 */
export const camposDoProvedor = (provider: string): string[] =>
  acharProvedorDeEmail(provider)?.campos || [];

export const precisaDeServidor = (provider: string): boolean =>
  camposDoProvedor(provider).includes("servidor");

/**
 * A credencial secreta desta integração.
 *
 * SMTP e Resend dividem a coluna `password`, e isso é decisão: é sempre UMA
 * credencial por integração, e duas colunas nulas onde só uma é usada
 * convidariam a gravar numa e ler da outra. O que muda é o rótulo na tela — o
 * catálogo chama o campo de `credencial` justamente para não dizer "senha"
 * num provedor que usa chave de API.
 */
export const credencialDe = (integracao: EmailIntegration): string =>
  integracao.password;

/** O que ainda falta para esta integração poder enviar. */
export const camposFaltando = (integracao: EmailIntegration): string[] => {
  const precisa = camposDoProvedor(integracao.provider);
  const faltando: string[] = [];

  if (precisa.includes("servidor") && !integracao.host) {
    faltando.push("o servidor");
  }

  if (!credencialDe(integracao)) {
    faltando.push(
      integracao.provider === "resend"
        ? "a chave de API"
        : integracao.provider === "gmail"
        ? "a senha de app"
        : "a senha"
    );
  }

  if (!integracao.fromEmail && !integracao.username) {
    faltando.push("o endereço de envio");
  }

  return faltando;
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

  /*
   * O que falta depende do PROVEDOR, e é lido do catálogo.
   *
   * Cravar `!integracao.host` aqui recusaria toda conta do Resend, que não tem
   * servidor nenhum — e o motivo seria "incompleta", mandando a loja procurar
   * um campo que a tela dela nem desenha.
   */
  const faltando = camposFaltando(integracao);

  if (faltando.length) {
    return {
      motivo: "incompleta",
      detalhe: `A conta de e-mail está incompleta: falta ${faltando.join(" e ")}.`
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
