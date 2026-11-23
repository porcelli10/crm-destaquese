import ServiceOrder from "../../models/ServiceOrder";
import { SERVICE_ORDER_STATUSES } from "./serviceOrderStatus";
import { NOMES_DAS_VARIAVEIS, VARIAVEIS_DA_OS, valoresDaOs } from "./valoresDaOs";

// Avisos automáticos ao cliente quando o status da O.S. muda.
//
// A configuração (quais status avisam e com que texto) fica em Settings, na
// chave abaixo, como um JSON único por empresa. Os valores daqui são só o
// ponto de partida de quem nunca salvou nada.

export const SERVICE_ORDER_NOTIFICATIONS_KEY = "serviceOrderNotifications";

/**
 * O template do aviso, para quando a janela de 24h está fechada (2026-11-23).
 *
 * O aviso era só texto livre, e texto livre não chega a cliente de balcão: em
 * 30 dias, 52 de 127 avisos de "serviço finalizado" não foram entregues (World
 * Tech 26 de 74, Oficial TI 20 de 35, Jacell 6 de 12).
 *
 * Escolhido POR STATUS em Avisos. "Concluído" nasce com o `pronto_retirada`
 * do funil "Assistência técnica" (2026-11-21, o único com modelo aprovado nas
 * contas); os outros, sem template. Gravado `null` = sem template. `variables` guarda o NOME da variável da O.S. para cada posição
 * `{{1}}`, `{{2}}`… — a mesma régua do template que leva o PDF.
 */
export interface AvisoPorTemplate {
  name: string;
  languageCode: string;
  variables: string[];
}

export interface StatusNotification {
  enabled: boolean;
  message: string;
  template: AvisoPorTemplate | null;
}

/** Template em branco ou sem nome vira `null`: nada de meio-configurado. */
export const parseAvisoPorTemplate = (raw: any): AvisoPorTemplate | null => {
  if (!raw || typeof raw !== "object") return null;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name) return null;
  const languageCode =
    typeof raw.languageCode === "string" && raw.languageCode.trim()
      ? raw.languageCode.trim()
      : "pt_BR";
  // Variável desconhecida sairia VAZIA, e parâmetro vazio faz a Meta recusar
  // a mensagem inteira. Descartada aqui, a falta aparece no log com o nome.
  const variables = Array.isArray(raw.variables)
    ? raw.variables
        .map((v: unknown) => String(v ?? "").trim())
        .filter((v: string) => NOMES_DAS_VARIAVEIS.includes(v))
    : [];
  return { name, languageCode, variables };
};

export type ServiceOrderNotificationConfig = Record<string, StatusNotification>;

/**
 * Variáveis aceitas no texto. A lista também é servida ao frontend, para o
 * usuário saber o que pode escrever sem precisar adivinhar.
 *
 * **Reexportada** de `valoresDaOs`: quem renderiza o texto e quem preenche os
 * `{{n}}` do template têm de conhecer exatamente o mesmo vocabulário. Duas
 * listas divergiriam, e o sintoma seria uma variável que a tela oferece e o
 * envio não sabe preencher — saindo literal para o cliente.
 */
export const NOTIFICATION_VARIABLES = VARIAVEIS_DA_OS;

export const DEFAULT_NOTIFICATIONS: Record<
  string,
  { enabled: boolean; message: string; templateName?: string }
> = {
  aberto: {
    enabled: false,
    message:
      "Olá! Recebemos seu equipamento e abrimos a ordem de serviço nº {{numero}}. Em breve retornamos com novidades."
  },
  avaliacao: {
    enabled: true,
    message:
      "Olá! Passando para informar o status da sua ordem de serviço nº {{numero}}: estamos avaliando o aparelho. Em breve retornamos com o diagnóstico."
  },
  orcamento: {
    enabled: false,
    message:
      "Olá! O orçamento da sua ordem de serviço nº {{numero}} ficou em {{total}}. Aguardamos seu retorno para dar andamento."
  },
  aprovado: {
    enabled: false,
    message:
      "Olá! Seu orçamento da ordem de serviço nº {{numero}} foi aprovado e já iniciamos o serviço. Previsão de entrega: {{previsao}}."
  },
  reprovado: {
    enabled: false,
    message:
      "Olá! Registramos a reprovação do orçamento da ordem de serviço nº {{numero}}. Seu equipamento está disponível para retirada."
  },
  sem_reparo: {
    enabled: false,
    message:
      "Olá! Avaliamos o equipamento da ordem de serviço nº {{numero}} e infelizmente não foi possível fazer o reparo. Ele está disponível para retirada."
  },
  concluido: {
    enabled: true,
    message:
      "Olá! Passando para informar o status da sua ordem de serviço nº {{numero}}: o serviço foi finalizado, você já pode vir fazer a retirada.",
    // O template padrão do funil "Assistência técnica" (coluna "Serviço
    // finalizado"). É o mesmo recado — aparelho pronto para retirada — e é o
    // único dos avisos que já tem modelo aprovado nas contas (2026-11-21).
    templateName: "pronto_retirada"
  },
  garantia: {
    enabled: false,
    message:
      "Olá! Sua ordem de serviço nº {{numero}} entrou em atendimento de garantia. Vamos avaliar o equipamento e retornamos em breve."
  }
};

// Sempre devolve TODOS os status (`SERVICE_ORDER_STATUSES`): o que veio do banco por cima do padrão. Assim um
// JSON antigo (gravado antes de um status novo existir) não deixa buracos, e
// lixo no valor não derruba o envio.
export const parseNotificationConfig = (
  raw?: string | null
): ServiceOrderNotificationConfig => {
  let stored: any = {};

  try {
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      stored = parsed;
    }
  } catch {
    stored = {};
  }

  const config: ServiceOrderNotificationConfig = {};

  SERVICE_ORDER_STATUSES.forEach(status => {
    const fallback = DEFAULT_NOTIFICATIONS[status];
    const entry = stored[status] || {};

    /*
     * O template, em três formas, nesta ordem:
     * - `template` gravado (a tela de Avisos, desde 23/11) vale como veio —
     *   inclusive `null`, que é "sem template";
     * - `templateName` (o formato de 21/11, só nome, sem variáveis);
     * - nunca gravado: o padrão do status.
     */
    const template =
      "template" in entry
        ? parseAvisoPorTemplate(entry.template)
        : parseAvisoPorTemplate({
            name:
              typeof entry.templateName === "string"
                ? entry.templateName
                : fallback?.templateName || ""
          });

    config[status] = {
      enabled:
        typeof entry.enabled === "boolean" ? entry.enabled : fallback.enabled,
      message:
        typeof entry.message === "string" && entry.message.trim()
          ? entry.message
          : fallback.message,
      template
    };
  });

  return config;
};

export const serializeNotificationConfig = (
  input: any
): ServiceOrderNotificationConfig => parseNotificationConfig(JSON.stringify(input || {}));

export const renderNotificationMessage = (
  template: string,
  serviceOrder: ServiceOrder
): string => {
  const values = valoresDaOs(serviceOrder);

  return template
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name) =>
      values[name] !== undefined ? values[name] : match
    )
    .trim();
};
