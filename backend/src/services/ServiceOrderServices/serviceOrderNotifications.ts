import ServiceOrder from "../../models/ServiceOrder";
import { SERVICE_ORDER_STATUSES } from "./serviceOrderStatus";
import { VARIAVEIS_DA_OS, valoresDaOs } from "./valoresDaOs";

// Avisos automáticos ao cliente quando o status da O.S. muda.
//
// A configuração (quais status avisam e com que texto) fica em Settings, na
// chave abaixo, como um JSON único por empresa. Os valores daqui são só o
// ponto de partida de quem nunca salvou nada.

export const SERVICE_ORDER_NOTIFICATIONS_KEY = "serviceOrderNotifications";

export interface StatusNotification {
  enabled: boolean;
  message: string;
  /**
   * Template APROVADO (sem variáveis) que leva o aviso quando a janela de 24h
   * está fechada — ver `NotifyServiceOrderStatusService`. Vazio = o status não
   * tem template e o aviso segue só como texto livre.
   */
  templateName?: string;
}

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

export const DEFAULT_NOTIFICATIONS: ServiceOrderNotificationConfig = {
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

    // Gravado (mesmo vazio) vale o gravado; nunca gravado vale o padrão — a
    // tela de Avisos ainda não edita este campo e salva sem ele.
    const templateName =
      typeof entry.templateName === "string"
        ? entry.templateName.trim()
        : fallback.templateName || "";

    config[status] = {
      enabled:
        typeof entry.enabled === "boolean" ? entry.enabled : fallback.enabled,
      message:
        typeof entry.message === "string" && entry.message.trim()
          ? entry.message
          : fallback.message,
      ...(templateName ? { templateName } : {})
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
