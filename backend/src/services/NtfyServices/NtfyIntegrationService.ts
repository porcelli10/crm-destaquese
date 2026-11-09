import crypto from "crypto";

import axios from "axios";

import AppError from "../../errors/AppError";
import { cabecalhoUtf8 } from "../../helpers/cabecalhoUtf8";
import NtfyIntegration from "../../models/NtfyIntegration";
import { logger } from "../../utils/logger";

/**
 * A configuração do ntfy da empresa.
 *
 * **Nem o token nem o tópico voltam por API para quem não é admin**: no
 * ntfy.sh público o nome do tópico é a senha — quem o souber assina e lê todo
 * número que a loja despachar. É a mesma régua da chave do SMS e da URL do
 * webhook de automação, que já vazou por `GET /settings`.
 */

const TIMEOUT = 15000;

export const SERVIDOR_PADRAO = "https://ntfy.sh";

/** O ntfy.sh público, onde o tópico é a única coisa que protege a leitura. */
export const ehServidorPublico = (serverUrl?: string | null): boolean =>
  /(^|\/\/)ntfy\.sh\/?$/i.test(String(serverUrl || "").trim());

/**
 * Um tópico que ninguém adivinha.
 *
 * 128 bits, o mesmo formato dos outros tokens do sistema. O prefixo legível
 * existe para quem olhar a lista de assinaturas no celular saber o que é
 * aquilo — sem ele, o app mostra 32 caracteres de hexadecimal e ninguém
 * lembra qual é de qual empresa.
 */
export const gerarTopico = (): string =>
  `crm-${crypto.randomBytes(16).toString("hex")}`;

/**
 * A URL normalizada, sem barra no fim.
 *
 * Uma barra sobrando produziria `https://ntfy.sh//topico`, que o ntfy trata
 * como outro tópico — e o sintoma seria "configurei e a notificação não
 * chega", com tudo parecendo certo na tela.
 */
export const normalizarServidor = (valor?: string | null): string => {
  const bruto = String(valor || "").trim();
  if (!bruto) return SERVIDOR_PADRAO;
  const comEsquema = /^https?:\/\//i.test(bruto) ? bruto : `https://${bruto}`;
  return comEsquema.replace(/\/+$/, "");
};

/**
 * O tópico aceita `[-_A-Za-z0-9]{1,64}` no ntfy. Barra é o caso que engana:
 * quem cola `ntfy.sh/meu-topico` no campo do tópico monta
 * `https://ntfy.sh/ntfy.sh/meu-topico` e nada chega.
 */
export const topicoValido = (topico?: string | null): boolean =>
  /^[-_A-Za-z0-9]{1,64}$/.test(String(topico || "").trim());

export interface NtfyParaTela {
  serverUrl: string;
  /** Só para admin — ver o cabeçalho deste arquivo. */
  topic: string | null;
  hasToken: boolean;
  active: boolean;
  lastError: string | null;
  lastCheckedAt: Date | null;
  /** A tela avisa quando o tópico é a única proteção. */
  servidorPublico: boolean;
}

export const paraTela = (
  integracao: NtfyIntegration | null,
  comSegredos = false
): NtfyParaTela | null => {
  if (!integracao) return null;

  return {
    serverUrl: integracao.serverUrl,
    topic: comSegredos ? integracao.topic : null,
    hasToken: Boolean(integracao.token),
    active: integracao.active,
    lastError: integracao.lastError,
    lastCheckedAt: integracao.lastCheckedAt,
    servidorPublico: ehServidorPublico(integracao.serverUrl)
  };
};

export const mostrar = async (
  companyId: number,
  comSegredos = false
): Promise<NtfyParaTela | null> =>
  paraTela(
    await NtfyIntegration.findOne({ where: { companyId } }),
    comSegredos
  );

/**
 * Grava a configuração.
 *
 * **Token em branco mantém o guardado** — mesma regra da chave do SMS: sem
 * isso, quem só quisesse trocar o tópico ou pausar teria de pedir o token de
 * novo, e o sintoma seria "parou de funcionar depois que mexi no nome".
 */
export const salvar = async ({
  companyId,
  serverUrl,
  topic,
  token,
  active
}: {
  companyId: number;
  serverUrl?: string;
  topic?: string;
  token?: string;
  active?: boolean;
}): Promise<NtfyParaTela> => {
  const existente = await NtfyIntegration.findOne({ where: { companyId } });

  const servidor = normalizarServidor(
    serverUrl === undefined ? existente?.serverUrl : serverUrl
  );

  /*
   * Tópico em branco na CRIAÇÃO ganha um aleatório em vez de recusar: no
   * ntfy.sh público um tópico escolhido a dedo ("destaquese") é adivinhável,
   * e adivinhar é ler. Na edição, em branco quer dizer "mantenha".
   */
  const alvoTopico = (topic ?? "").trim() || existente?.topic || gerarTopico();

  if (!topicoValido(alvoTopico)) {
    throw new AppError(
      "Tópico inválido. Use apenas letras, números, hífen e sublinhado (sem barras nem espaços).",
      400
    );
  }

  const chave = (token || "").trim();

  if (existente) {
    await existente.update({
      serverUrl: servidor,
      topic: alvoTopico,
      // `undefined` não é gravado pelo Sequelize — é assim que o token em
      // branco preserva o que está lá.
      token: chave || undefined,
      active: active === undefined ? existente.active : active,
      // Trocar credencial ou destino invalida o diagnóstico anterior.
      lastError: null,
      lastCheckedAt: null
    } as any);

    return paraTela(existente, true) as NtfyParaTela;
  }

  const criada = await NtfyIntegration.create({
    companyId,
    serverUrl: servidor,
    topic: alvoTopico,
    token: chave || null,
    active: active === undefined ? true : active
  } as any);

  logger.info(
    `[ntfy] empresa ${companyId} configurou o aviso de ligação em ${servidor}`
  );

  return paraTela(criada, true) as NtfyParaTela;
};

export const remover = async (companyId: number): Promise<void> => {
  const existente = await NtfyIntegration.findOne({ where: { companyId } });
  if (existente) await existente.destroy();
};

export interface RespostaDoNtfy {
  ok: boolean;
  erro?: string;
}

const detalheDoErro = (err: any): string => {
  const status = err?.response?.status;
  const corpo = err?.response?.data;

  if (status === 401 || status === 403) {
    return "O servidor recusou a credencial. Confira o token — e, num servidor com autenticação, se ele pode publicar neste tópico.";
  }

  if (status === 404) {
    return "O servidor respondeu 404. Confira a URL.";
  }

  if (status === 429) {
    return "O servidor recusou por excesso de mensagens (limite do ntfy.sh). Tente de novo em alguns minutos.";
  }

  if (typeof corpo === "string" && corpo.trim()) return corpo.trim().slice(0, 300);
  if (corpo?.error) return String(corpo.error).slice(0, 300);

  return err?.message || String(err);
};

/**
 * Publica no tópico. É o único ponto que fala com o ntfy.
 *
 * Os campos vão por CABEÇALHO e o corpo é o texto puro — é o formato que o
 * servidor real aceitou na verificação de 2026-09-02, e é o que faz o
 * endpoint `/raw` devolver exatamente o número.
 */
export const publicar = async ({
  serverUrl,
  topic,
  token,
  message,
  title,
  tags,
  click,
  actions,
  priority
}: {
  serverUrl: string;
  topic: string;
  token?: string | null;
  message: string;
  title?: string;
  tags?: string[];
  click?: string;
  actions?: string;
  priority?: string;
}): Promise<RespostaDoNtfy> => {
  try {
    const cabecalhos: Record<string, string> = {
      /*
       * O corpo é texto puro e pode ter acento (o nome vai no Title, que
       * também pode). Sem o charset, servidor e app podem ler como latin1 e
       * o nome chega com caractere trocado.
       */
      "Content-Type": "text/plain; charset=utf-8"
    };

    /*
     * O nome do contato vai aqui e pode ter emoji ("Fábio📶"): o Node recusa
     * caractere fora de latin1 no cabeçalho ANTES de enviar, e o botão
     * "ficava mudo" (09/11/2026). O `cabecalhoUtf8` codifica em RFC 2047,
     * que o ntfy lê; ASCII puro passa intacto.
     */
    if (title) cabecalhos.Title = cabecalhoUtf8(title);
    if (tags?.length) cabecalhos.Tags = tags.join(",");
    if (click) cabecalhos.Click = click;
    if (actions) cabecalhos.Actions = actions;
    if (priority) cabecalhos.Priority = priority;
    if (token) cabecalhos.Authorization = `Bearer ${token}`;

    await axios.post(`${normalizarServidor(serverUrl)}/${topic}`, message, {
      headers: cabecalhos,
      timeout: TIMEOUT
    });

    return { ok: true };
  } catch (err: any) {
    return { ok: false, erro: detalheDoErro(err) };
  }
};

/**
 * "Testar" MANDA uma notificação de verdade.
 *
 * Diferente do SMS, onde o teste consulta o saldo e não gasta nada, aqui não
 * existe nada barato para consultar — e o que a pessoa precisa saber não é se
 * a credencial vale, é se **o celular dela apita**. Um teste que não faz o
 * aparelho tocar não responderia a pergunta que se está fazendo.
 */
export const testar = async (companyId: number): Promise<RespostaDoNtfy> => {
  const existente = await NtfyIntegration.findOne({ where: { companyId } });

  if (!existente) {
    return { ok: false, erro: "Nenhum ntfy configurado." };
  }

  const r = await publicar({
    serverUrl: existente.serverUrl,
    topic: existente.topic,
    token: existente.token,
    title: "Teste do CRM",
    message: "Se você recebeu isto, o aviso de ligação está funcionando.",
    tags: ["white_check_mark"]
  });

  await existente.update({
    lastError: r.ok ? null : r.erro || "falha desconhecida",
    lastCheckedAt: new Date()
  } as any);

  return r;
};
