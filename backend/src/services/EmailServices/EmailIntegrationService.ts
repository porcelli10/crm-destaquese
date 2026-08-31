import AppError from "../../errors/AppError";
import EmailIntegration from "../../models/EmailIntegration";
import { logger } from "../../utils/logger";
import {
  acharProvedorDeEmail,
  montarProvedorDeEmail,
  precisaDeServidor,
  ResultadoDaVerificacao,
  PROVEDORES_DE_EMAIL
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
  const servidor = (host ?? existente?.host ?? "").trim();
  const seguro = secure === undefined ? Boolean(existente?.secure) : Boolean(secure);
  const usuario = (username ?? existente?.username ?? "").trim();

  /*
   * A conferência é sobre o valor FINAL, não sobre o que veio no corpo.
   *
   * Na edição, mandar só o `active` é o caso comum — validar o que chegou
   * recusaria uma pausa legítima por "falta o servidor", que está gravado. É a
   * mesma régua do interruptor de avaliação do Google na roleta.
   */
  const remetente = (
    fromEmail === undefined ? existente?.fromEmail : fromEmail
  ) || usuario;

  /*
   * O servidor só é exigido de quem usa servidor. O Resend não tem nenhum —
   * cobrar `host` dele recusaria uma configuração correta, pedindo um campo
   * que a tela daquele provedor nem desenha.
   */
  if (precisaDeServidor(alvo) && !servidor) {
    throw new AppError("Informe o servidor SMTP (ex.: smtp.gmail.com).", 400);
  }

  if (!remetente || !pareceEmail(remetente)) {
    throw new AppError(
      "Informe um endereço de envio válido (ex.: financeiro@sualoja.com.br).",
      400
    );
  }

  const respostaPara = replyTo === undefined ? existente?.replyTo : replyTo;

  if (respostaPara && !pareceEmail(respostaPara)) {
    throw new AppError("O e-mail de resposta não é válido.", 400);
  }

  if (!existente && !senha) {
    // A frase muda com o provedor: "senha" num provedor de chave de API manda
    // a pessoa procurar um campo que nao existe.
    throw new AppError(
      alvo === "resend"
        ? "Informe a chave de API do Resend (ela comeca com re_)."
        : "Informe a senha da conta de e-mail.",
      400
    );
  }

  const campos = {
    provider: alvo,
    host: servidor,
    port: portaValida(port === undefined ? existente?.port : port, seguro),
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
  const servidor = (dados?.host || existente?.host || "").trim();

  const alvoProvider = dados?.provider || existente?.provider || "smtp";

  if (precisaDeServidor(alvoProvider) && !servidor) {
    return { ok: false, erro: "Informe o servidor SMTP." };
  }
  if (!senha) {
    return {
      ok: false,
      erro:
        alvoProvider === "resend"
          ? "Nenhuma chave de API configurada."
          : "Nenhuma senha configurada."
    };
  }

  const seguro =
    dados?.secure === undefined ? Boolean(existente?.secure) : Boolean(dados.secure);

  /*
   * Um objeto de trabalho, não um `create`: testar não pode gravar integração
   * nenhuma. `build` monta a instância em memória e o provedor lê dela.
   */
  const alvo = EmailIntegration.build({
    provider: alvoProvider,
    host: servidor,
    port: portaValida(
      dados?.port === undefined ? existente?.port : dados.port,
      seguro
    ),
    secure: seguro,
    username: (dados?.username || existente?.username || "").trim(),
    password: senha,
    fromEmail: dados?.fromEmail || existente?.fromEmail,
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
