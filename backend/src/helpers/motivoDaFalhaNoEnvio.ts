/**
 * Traduz a recusa da Meta em uma frase que o atendente entende.
 *
 * Até 2026-08-17 todos os senders faziam a mesma coisa no `catch`: logavam o
 * erro real e lançavam `AppError("ERR_SENDING_WAPP_MSG")` — que a tela traduz
 * para "Erro ao enviar mensagem do WhatsApp. Verifique a página de conexões".
 * O motivo mais comum de falha é a **janela de 24h fechada**, e nesse caso a
 * frase manda olhar o lugar errado: a conexão está perfeita, quem não pode
 * receber é o contato. O atendente reenviava, reiniciava a conexão e a
 * mensagem continuava não saindo, sem nada na tela dizendo por quê.
 *
 * O que a Meta devolve:
 *
 * ```json
 * { "error": { "message": "(#131047) Re-engagement message", "code": 131047,
 *   "error_subcode": 2534022,
 *   "error_data": { "details": "Message failed to send because more than 24
 *                               hours have passed..." } } }
 * ```
 *
 * Código desconhecido NÃO vira frase inventada: cai no `error.message` da
 * própria Meta e, sem ele, no `ERR_SENDING_WAPP_MSG` de sempre — a tradução
 * antiga continua valendo para tudo que não sabemos explicar.
 */

/** Canal de origem: muda a leitura do código 10 e a saída sugerida. */
export type CanalDoEnvio = "whatsapp" | "instagram" | "messenger";

/** Fora da janela, no WhatsApp, ainda há saída: template aprovado. */
const JANELA_WHATSAPP =
  "A mensagem não foi enviada: a janela de 24 horas fechou. " +
  "O cliente não responde há mais de 24h e a Meta só aceita template " +
  "aprovado — use o botão de template para reabrir a conversa.";

/** No Instagram não há HSM: passada a janela, não existe forma de enviar. */
const JANELA_INSTAGRAM =
  "A mensagem não foi enviada: a janela de 24 horas do Instagram fechou. " +
  "O Instagram não tem template — só é possível responder depois que o " +
  "cliente escrever de novo.";

/** No Messenger também não há template; a tag HUMAN_AGENT (7 dias) é tentada antes de desistir. */
const JANELA_MESSENGER =
  "A mensagem não foi enviada: a janela de 24 horas do Messenger fechou. " +
  "O Messenger não tem template — só é possível responder depois que o " +
  "cliente escrever de novo.";

const LIMITE_DE_ENVIO =
  "A mensagem não foi enviada: a Meta limitou temporariamente os envios " +
  "deste número. Tente de novo em alguns minutos.";

const TOKEN_INVALIDO =
  "A mensagem não foi enviada: a autorização da conexão expirou ou foi " +
  "revogada. Reconecte o número na página de Conexões.";

/**
 * 131042 — a WABA não tem forma de pagamento/moeda configurada no Gerenciador
 * de Negócios. Só aparece em conversa iniciada pela EMPRESA (template), que é
 * a cobrada; por isso o número recebe e responde normalmente dentro das 24h, e
 * o problema chega como "o template não funciona".
 *
 * Não mandamos tentar de novo: repetir dá o mesmo erro até alguém com acesso
 * ao Gerenciador de Negócios do cliente configurar a conta.
 */
const PAGAMENTO_NAO_CONFIGURADO =
  "O template não foi enviado: a conta do WhatsApp Business desta empresa " +
  "está sem forma de pagamento/moeda configurada no Gerenciador de Negócios " +
  "da Meta. Conversa iniciada pela empresa é cobrada, então ela é recusada " +
  "até isso ser resolvido — responder dentro das 24h continua funcionando. " +
  "Quem resolve é o responsável pela conta da Meta, em Configurações do " +
  "WhatsApp Business › Faturamento.";

/**
 * Códigos da Cloud API / Graph que sabemos explicar. Só entra aqui código cujo
 * significado é estável — o resto cai no texto da própria Meta.
 */
const MOTIVO_POR_CODIGO: Record<number, string> = {
  // Janela de 24h (131047 é o atual; 470 é o código antigo, ainda visto)
  131047: JANELA_WHATSAPP,
  470: JANELA_WHATSAPP,

  131026:
    "A mensagem não foi enviada: o WhatsApp não conseguiu entregar ao " +
    "contato. O número pode não ter WhatsApp, estar desatualizado ou ter " +
    "bloqueado o recebimento.",
  133010:
    "A mensagem não foi enviada: este número não está registrado na API " +
    "Oficial. Refaça a conexão na página de Conexões.",
  131031:
    "A mensagem não foi enviada: a conta do WhatsApp está restrita ou " +
    "bloqueada pela Meta. Verifique o Gerenciador do WhatsApp Business.",
  131042: PAGAMENTO_NAO_CONFIGURADO,

  131051:
    "A mensagem não foi enviada: este tipo de mensagem não é aceito pelo " +
    "canal.",
  131052:
    "A mensagem não foi enviada: a Meta não conseguiu baixar o arquivo.",
  131053:
    "A mensagem não foi enviada: a Meta recusou o arquivo (formato ou " +
    "tamanho fora do aceito).",

  131048: LIMITE_DE_ENVIO,
  131056: LIMITE_DE_ENVIO,
  130429: LIMITE_DE_ENVIO,
  80007: LIMITE_DE_ENVIO,
  613: LIMITE_DE_ENVIO,

  190: TOKEN_INVALIDO,
  102: TOKEN_INVALIDO,

  // Template: a recusa é do modelo, não do contato — dizer "janela" aqui
  // mandaria procurar do lado errado.
  132000:
    "O template não foi enviado: a quantidade de variáveis não bate com a " +
    "do modelo aprovado.",
  132001:
    "O template não foi enviado: este modelo não existe nesta conta ou não " +
    "está aprovado no idioma escolhido.",
  132012:
    "O template não foi enviado: alguma variável está num formato que a " +
    "Meta não aceita.",
  132015:
    "O template não foi enviado: a Meta pausou este modelo por baixa " +
    "qualidade. Use outro até ele voltar.",
  132016:
    "O template não foi enviado: a Meta desativou este modelo por baixa " +
    "qualidade.",

  551:
    "A mensagem não foi enviada: esta pessoa não está disponível para " +
    "receber mensagens agora (pode ter bloqueado a conta)."
};

/**
 * Subcódigo de "fora da janela permitida" no Messenger/Instagram. Vem junto do
 * código 10, que sozinho também significa falta de permissão — por isso o
 * subcódigo é conferido antes.
 */
const SUBCODIGOS_FORA_DA_JANELA = [2534022, 2018278]; // Instagram, Messenger

/** A recusa por janela também se reconhece pelo texto, quando o código muda. */
const dizQueEstaForaDaJanela = (texto: string): boolean => {
  const t = texto.toLowerCase();
  return (
    t.includes("outside of allowed window") ||
    t.includes("outside the allowed window") ||
    t.includes("more than 24 hours") ||
    t.includes("re-engagement message")
  );
};

/**
 * Traduz um objeto de erro da Meta — o `error` da resposta HTTP **ou** um item
 * de `statuses[].errors[]` do webhook, que têm o mesmo formato.
 *
 * Existe separado porque a recusa chega por dois caminhos: na hora do envio
 * (a chamada falha) ou depois, por webhook de status, quando a Meta aceitou o
 * POST e só então descobriu que não podia entregar. Os dois precisam dizer a
 * MESMA frase — duas traduções divergiriam, e o atendente veria explicações
 * diferentes para a mesma recusa.
 *
 * Devolve `null` quando não há erro nenhum para ler.
 */
export const motivoDoErroDaMeta = (
  erroDaMeta: any,
  canal: CanalDoEnvio = "whatsapp"
): string | null => {
  if (!erroDaMeta) return null;

  const janelaDoCanal =
    canal === "instagram"
      ? JANELA_INSTAGRAM
      : canal === "messenger"
      ? JANELA_MESSENGER
      : JANELA_WHATSAPP;

  const codigo = Number(erroDaMeta.code);
  const subcodigo = Number(erroDaMeta.error_subcode);
  // `title` só aparece no webhook de status; `message`, só na resposta HTTP.
  const texto = [
    erroDaMeta.message,
    erroDaMeta.title,
    erroDaMeta.error_data?.details
  ]
    .filter(Boolean)
    .join(" ");

  if (SUBCODIGOS_FORA_DA_JANELA.includes(subcodigo) || dizQueEstaForaDaJanela(texto)) {
    return janelaDoCanal;
  }

  // No Instagram o #10 é o que responde tanto a janela fechada quanto a
  // falta de permissão de mensagens, e a Meta não distingue os dois na
  // resposta. Dizer os dois é honesto; escolher um seria chute.
  if (canal === "instagram" && codigo === 10) {
    return (
      "A mensagem não foi enviada: a Meta recusou (#10). Isso acontece " +
      "quando a janela de 24 horas fechou ou quando a conta não tem " +
      "permissão para enviar mensagens."
    );
  }

  if (MOTIVO_POR_CODIGO[codigo]) {
    return MOTIVO_POR_CODIGO[codigo];
  }

  // Código que não sabemos explicar: repassamos o que a Meta disse. É em
  // inglês, mas diz muito mais do que "verifique a página de conexões".
  const detalhe =
    erroDaMeta.error_data?.details || erroDaMeta.message || erroDaMeta.title;
  if (detalhe) {
    return `A mensagem não foi enviada. A Meta recusou: ${detalhe}`;
  }

  return null;
};

/**
 * 131000 ("Something went wrong") na RESPOSTA do envio: a Meta às vezes entrega
 * mesmo assim. InovaTec (30/11): a tela disse "não foi enviada", a atendente
 * tentou de novo, e a cliente respondeu ao conteúdo da mensagem "recusada".
 * Dizer "não foi enviada" leva a reenviar e o cliente recebe em dobro; reenviar
 * sozinho é proibido pelo mesmo motivo (ver deveReenviarSemPrevia).
 *
 * Só no caminho do envio: no webhook de status (`motivoDoErroDaMeta` direto) o
 * 131000 vem num `failed` da Meta e a mensagem não chegou mesmo.
 */
const ENVIO_INCERTO =
  "A Meta devolveu um erro genérico (#131000) e a mensagem PODE ter chegado ao " +
  "cliente mesmo assim. Antes de reenviar, confira com ele, para não chegar em dobro.";

/**
 * Devolve a frase a ser mostrada na tela. Nunca lança: é chamada de dentro de
 * um `catch`.
 */
export const motivoDaFalhaNoEnvio = (
  err: any,
  canal: CanalDoEnvio = "whatsapp"
): string => {
  if (canal === "whatsapp" && Number(err?.response?.data?.error?.code) === 131000) {
    return ENVIO_INCERTO;
  }
  const motivo = motivoDoErroDaMeta(err?.response?.data?.error, canal);
  if (motivo) return motivo;

  // Sem corpo de erro: ou a resposta não é da Meta, ou nem houve resposta.
  const status = Number(err?.response?.status);
  if (status === 401 || status === 403) {
    return TOKEN_INVALIDO;
  }
  if (status === 429) {
    return LIMITE_DE_ENVIO;
  }

  // Falha de rede/timeout — o oposto de uma recusa: ninguém disse que não.
  if (!err?.response && (err?.code || err?.message)) {
    return (
      "A mensagem não foi enviada: falha de comunicação com a Meta. " +
      "Tente novamente."
    );
  }

  // Nada reconhecível: a mensagem antiga, que a tela já traduz.
  return "ERR_SENDING_WAPP_MSG";
};

/**
 * Código numérico da recusa, para ir junto da frase na resposta HTTP
 * (`AppError` → `app.ts` → `{ error, metaCode, metaSubcode }`).
 *
 * A frase é para o atendente; o código é para quem consome a API por máquina.
 * O agente de IA (repo do agente, `lib/whatsapp.ts`) precisa saber se o lead
 * RECEBEU ou não — e adivinhava pelo texto da frase, o que quebra quando a
 * frase muda e não distingue "Something went wrong" (incerto: no caso Alfa
 * 02/09 a Meta recusou e entregou) de uma recusa de verdade. `null` quando o
 * erro não veio da Meta (rede, token, resposta sem corpo).
 */
export const codigoDoErroDaMeta = (
  err: any
): { metaCode: number; metaSubcode?: number } | null => {
  const erro = err?.response?.data?.error;
  const code = Number(erro?.code);
  if (!erro || !Number.isFinite(code)) return null;
  const sub = Number(erro.error_subcode);
  return Number.isFinite(sub) && erro.error_subcode !== undefined
    ? { metaCode: code, metaSubcode: sub }
    : { metaCode: code };
};

export default motivoDaFalhaNoEnvio;
