import AppError from "../../errors/AppError";
import EmailIntegration from "../../models/EmailIntegration";
import { logger } from "../../utils/logger";
import {
  acharProvedorDeEmail,
  montarProvedorDeEmail,
  precisaDeServidor,
  ResultadoDaVerificacao,
  PROVEDORES_DE_EMAIL,
  PRESET_GMAIL
} from "./emailProvider";
import { pareceEmail } from "./EmailOptOutService";

/**
 * A conta de e-mail do próprio cliente, conectada ao CRM.
 *
 * A **`password` nunca sai daqui**: quem monta a resposta é o `paraTela`, que
 * expõe só `hasPassword`. Mesma regra da chave do SMS, do token do Minha Loja
 * Conectada e do refresh token do Google — credencial que dispara mensagem em
 * nome do cliente não volta por API, nem para admin.
 */

export { PROVEDORES_DE_EMAIL };

export interface IntegracaoDeEmailParaTela {
  provider: string;
  host: string | null;
  port: number | null;
  secure: boolean;
  username: string | null;
  hasPassword: boolean;
  fromEmail: string | null;
  fromName: string | null;
  replyTo: string | null;
  active: boolean;
  lastError: string | null;
  lastCheckedAt: Date | null;
}

export const paraTela = (
  integracao: EmailIntegration | null
): IntegracaoDeEmailParaTela | null => {
  if (!integracao) return null;

  return {
    provider: integracao.provider,
    host: integracao.host,
    port: integracao.port,
    secure: integracao.secure,
    username: integracao.username,
    hasPassword: Boolean(integracao.password),
    fromEmail: integracao.fromEmail,
    fromName: integracao.fromName,
    replyTo: integracao.replyTo,
    active: integracao.active,
    lastError: integracao.lastError,
    lastCheckedAt: integracao.lastCheckedAt
  };
};

export const mostrar = async (
  companyId: number
): Promise<IntegracaoDeEmailParaTela | null> =>
  paraTela(await EmailIntegration.findOne({ where: { companyId } }));

interface DadosDaIntegracao {
  companyId: number;
  provider?: string;
  host?: string;
  port?: number | string | null;
  secure?: boolean;
  username?: string;
  password?: string;
  fromEmail?: string | null;
  fromName?: string | null;
  replyTo?: string | null;
  active?: boolean;
}

/**
 * A porta em número, com o padrão saindo do `secure`.
 *
 * 465 fala TLS desde o primeiro byte; 587 começa em claro e sobe com
 * STARTTLS. Trocar os dois dá um erro de handshake que não diz o que fazer, e
 * é o engano mais comum de quem configura SMTP à mão — por isso o padrão
 * acompanha o interruptor em vez de ser um número fixo.
 */
const portaValida = (
  porta: number | string | null | undefined,
  secure: boolean
): number => {
  const n = Number(porta);
  if (Number.isInteger(n) && n > 0 && n <= 65535) return n;
  return secure ? 465 : 587;
};

/**
 * Grava a integração.
 *
 * **Senha em branco mantém a guardada.** Sem isso, quem só quisesse corrigir o
 * nome do remetente ou pausar o envio teria de pedir a credencial ao cliente
 * de novo — e o sintoma seria "parou de funcionar depois que mexi no nome", o
 * mesmo defeito que a edição do Instagram já teve.
 */
export const salvar = async ({
  companyId,
  provider,
  host,
  port,
  secure,
  username,
  password,
  fromEmail,
  fromName,
  replyTo,
  active
}: DadosDaIntegracao): Promise<IntegracaoDeEmailParaTela> => {
  const existente = await EmailIntegration.findOne({ where: { companyId } });

  const alvo = provider || existente?.provider || "smtp";

  if (!acharProvedorDeEmail(alvo)) {
    throw new AppError("Provedor de e-mail não suportado.", 400);
  }

  const senha = (password || "").trim();
  const usuario = (username ?? existente?.username ?? "").trim();

  /*
   * O preset do Gmail decide servidor, porta e segurança — ver PRESET_GMAIL.
   *
   * Ele decide no SERVIDOR e não na tela, e por isso ignora o que veio no
   * corpo: a tela do preset não desenha esses campos, então o que chegasse
   * neles seria sobra de outro provedor escolhido antes.
   */
  const preset = alvo === "gmail" ? PRESET_GMAIL : null;

  const servidor = preset ? preset.host : (host ?? existente?.host ?? "").trim();
  const seguro = preset
    ? preset.secure
    : secure === undefined
    ? Boolean(existente?.secure)
    : Boolean(secure);

  /*
   * A conferência é sobre o valor FINAL, não sobre o que veio no corpo.
   *
   * Na edição, mandar só o `active` é o caso comum — validar o que chegou
   * recusaria uma pausa legítima por "falta o servidor", que está gravado. É a
   * mesma régua do interruptor de avaliação do Google na roleta.
   */
  /*
   * No preset do Gmail o remetente É o usuário, sempre.
   *
   * O Google reescreve o `From` que não bate com a conta autenticada, então
   * guardar outro endereço aqui gravaria uma promessa que o Gmail não cumpre —
   * e o pior é que ela seria SILENCIOSA: a loja veria "financeiro@sualoja" na
   * configuração e o cliente receberia do `@gmail.com`. Herdar o
   * `fromEmail` de um provedor anterior produziria exatamente isso ao trocar
   * de Resend ou SMTP para o preset.
   *
   * Quem precisa de um remetente diferente tem alias no "Enviar e-mail como"
   * do Gmail e usa o SMTP genérico, que oferece o campo.
   */
  const remetente = preset
    ? usuario
    : (fromEmail === undefined ? existente?.fromEmail : fromEmail) || usuario;

  /*
   * O servidor só é exigido de quem usa servidor. O Resend não tem nenhum —
   * cobrar `host` dele recusaria uma configuração correta, pedindo um campo
   * que a tela daquele provedor nem desenha.
   */
  if (precisaDeServidor(alvo) && !servidor) {
    throw new AppError("Informe o servidor SMTP (ex.: smtp.gmail.com).", 400);
  }

  if (!remetente || !pareceEmail(remetente)) {
    /*
     * A frase muda com o provedor: no preset do Gmail o remetente É o usuário,
     * e "informe um endereço de envio" mandaria a pessoa procurar um campo que
     * aquela tela não desenha.
     */
    throw new AppError(
      preset
        ? "Informe o endereço Gmail da loja (ex.: sualoja@gmail.com)."
        : "Informe um endereço de envio válido (ex.: financeiro@sualoja.com.br).",
      400
    );
  }

  const respostaPara = replyTo === undefined ? existente?.replyTo : replyTo;

  if (respostaPara && !pareceEmail(respostaPara)) {
    throw new AppError("O e-mail de resposta não é válido.", 400);
  }

  /*
   * Trocar de provedor EXIGE credencial nova, e isto não é rigor.
   *
   * A guardada pertence ao provedor anterior: a chave `re_` do Resend não é
   * senha de SMTP, e vice-versa. Sem esta condição, trocar de Resend para
   * Gmail com o campo em branco preservaria a chave (o `undefined` do
   * Sequelize é o que faz a senha vazia manter a guardada, logo abaixo),
   * gravaria uma integração com cara de completa, e a autenticação falharia
   * depois com um 535 que manda olhar a senha da conta Google — que está
   * certa.
   *
   * É o caminho que as duas empresas da base vão percorrer: as duas estão em
   * Resend com remetente @gmail.com, que é justamente o beco que o preset
   * veio resolver.
   */
  const trocouDeProvedor = Boolean(existente) && existente.provider !== alvo;

  if ((!existente || trocouDeProvedor) && !senha) {
    // A frase muda com o provedor: "senha" num provedor de chave de API manda
    // a pessoa procurar um campo que não existe.
    const oQuePedir =
      alvo === "resend"
        ? "Informe a chave de API do Resend (ela começa com re_)."
        : alvo === "gmail"
        ? "Informe a senha de app do Gmail — 16 caracteres, geradas em myaccount.google.com/apppasswords."
        : "Informe a senha da conta de e-mail.";

    throw new AppError(
      trocouDeProvedor
        ? `Ao trocar de provedor é preciso informar a credencial nova: a guardada é do provedor anterior. ${oQuePedir}`
        : oQuePedir,
      400
    );
  }

  const campos = {
    provider: alvo,
    host: servidor,
    port: preset
      ? preset.port
      : portaValida(port === undefined ? existente?.port : port, seguro),
    secure: seguro,
    username: usuario || null,
    fromEmail: remetente,
    fromName: (fromName === undefined ? existente?.fromName : fromName) || null,
    replyTo: respostaPara || null,
    active: active === undefined ? existente?.active ?? true : Boolean(active)
  };

  if (existente) {
    await existente.update({
      ...campos,
      // `undefined` não é gravado pelo Sequelize — é assim que a senha em
      // branco preserva a que está lá.
      password: senha || undefined,
      // Trocar a senha invalida o diagnóstico anterior: manter o erro velho
      // faria a tela acusar um problema que talvez já não exista.
      lastError: senha ? null : existente.lastError,
      lastCheckedAt: senha ? null : existente.lastCheckedAt
    } as any);

    return paraTela(existente) as IntegracaoDeEmailParaTela;
  }

  const criada = await EmailIntegration.create({
    companyId,
    ...campos,
    password: senha
  } as any);

  logger.info(
    `[email] empresa ${companyId} conectou a propria conta (${alvo}, ${servidor})`
  );

  return paraTela(criada) as IntegracaoDeEmailParaTela;
};

export const remover = async (companyId: number): Promise<void> => {
  const existente = await EmailIntegration.findOne({ where: { companyId } });
  if (existente) await existente.destroy();
};

/**
 * Valida a credencial **sem mandar e-mail para ninguém** (handshake + AUTH).
 *
 * O resultado é gravado em `lastError`/`lastCheckedAt` para a tela responder
 * "está funcionando?" sem ninguém abrir log de container — como
 * `MetaConversionConfigs`, `StockIntegrations` e `SmsIntegrations` já fazem.
 */
export const testar = async (
  companyId: number,
  dados?: Partial<DadosDaIntegracao>
): Promise<ResultadoDaVerificacao> => {
  const existente = await EmailIntegration.findOne({ where: { companyId } });

  const senha = (dados?.password || "").trim() || existente?.password;

  const alvoProvider = dados?.provider || existente?.provider || "smtp";

  /*
   * O preset vale no teste TAMBÉM, e isto não é simetria de código.
   *
   * A tela do Gmail não desenha servidor nem porta, então aqui eles chegariam
   * vazios: sem o preset, "Testar" montaria um SMTP apontando para host ""
   * e falharia com um erro de conexão que manda conferir um endereço que a
   * pessoa nunca digitou. E o teste é justamente o passo em que ela está
   * conferindo a senha de app antes de salvar.
   */
  const presetDoTeste = alvoProvider === "gmail" ? PRESET_GMAIL : null;

  const servidor = presetDoTeste
    ? presetDoTeste.host
    : (dados?.host || existente?.host || "").trim();

  if (precisaDeServidor(alvoProvider) && !servidor) {
    return { ok: false, erro: "Informe o servidor SMTP." };
  }
  if (!senha) {
    return {
      ok: false,
      erro:
        alvoProvider === "resend"
          ? "Nenhuma chave de API configurada."
          : alvoProvider === "gmail"
          ? "Nenhuma senha de app configurada."
          : "Nenhuma senha configurada."
    };
  }

  const seguro = presetDoTeste
    ? presetDoTeste.secure
    : dados?.secure === undefined
    ? Boolean(existente?.secure)
    : Boolean(dados.secure);

  /*
   * Um objeto de trabalho, não um `create`: testar não pode gravar integração
   * nenhuma. `build` monta a instância em memória e o provedor lê dela.
   */
  const alvo = EmailIntegration.build({
    provider: alvoProvider,
    host: servidor,
    port: presetDoTeste
      ? presetDoTeste.port
      : portaValida(
          dados?.port === undefined ? existente?.port : dados.port,
          seguro
        ),
    secure: seguro,
    username: (dados?.username || existente?.username || "").trim(),
    password: senha,
    // No Gmail o remetente é o usuário, como na gravação: herdar o
    // `fromEmail` do provedor anterior testaria um remetente que o Google
    // reescreveria de qualquer jeito.
    fromEmail: presetDoTeste
      ? (dados?.username || existente?.username || "").trim()
      : dados?.fromEmail || existente?.fromEmail,
    fromName: dados?.fromName || existente?.fromName
  } as any);

  const resultado = await montarProvedorDeEmail(alvo).verificar();

  /*
   * Só carimba o diagnóstico quando o teste foi sobre a credencial JÁ SALVA.
   * Testar uma senha digitada e ainda não gravada não pode marcar erro na
   * integração que está funcionando — a pessoa está justamente conferindo
   * antes de trocar. Mesma regra do "Testar" do SMS.
   */
  const testouAGravada = !dados?.password && !dados?.host;

  if (existente && testouAGravada) {
    await existente.update({
      lastError: resultado.ok ? null : resultado.erro || "falha desconhecida",
      lastCheckedAt: new Date()
    } as any);
  }

  return resultado;
};
