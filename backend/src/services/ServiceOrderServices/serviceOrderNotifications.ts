import { format } from "date-fns";
import ServiceOrder from "../../models/ServiceOrder";
import { SERVICE_ORDER_STATUSES, statusLabel } from "./serviceOrderStatus";

// Avisos automáticos ao cliente quando o status da O.S. muda.
//
// A configuração (quais status avisam e com que texto) fica em Settings, na
// chave abaixo, como um JSON único por empresa. Os valores daqui são só o
// ponto de partida de quem nunca salvou nada.

export const SERVICE_ORDER_NOTIFICATIONS_KEY = "serviceOrderNotifications";

export interface StatusNotification {
  enabled: boolean;
  message: string;
}

export type ServiceOrderNotificationConfig = Record<string, StatusNotification>;

// Variáveis aceitas no texto. A lista também é servida ao frontend, para o
// usuário saber o que pode escrever sem precisar adivinhar.
export const NOTIFICATION_VARIABLES = [
  { key: "{{numero}}", label: "Número da O.S. (0001)" },
  { key: "{{cliente}}", label: "Nome do cliente" },
  { key: "{{status}}", label: "Situação atual (Em avaliação, Concluído...)" },
  { key: "{{equipamento}}", label: "Equipamento, marca e modelo" },
  { key: "{{marca}}", label: "Marca" },
  { key: "{{modelo}}", label: "Modelo" },
  { key: "{{previsao}}", label: "Previsão de entrega" },
  { key: "{{total}}", label: "Valor total" },
  { key: "{{link}}", label: "Link para o cliente acompanhar a O.S." }
];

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
  concluido: {
    enabled: true,
    message:
      "Olá! Passando para informar o status da sua ordem de serviço nº {{numero}}: o serviço foi finalizado, você já pode vir fazer a retirada."
  },
  garantia: {
    enabled: false,
    message:
      "Olá! Sua ordem de serviço nº {{numero}} entrou em atendimento de garantia. Vamos avaliar o equipamento e retornamos em breve."
  }
};

// Sempre devolve os 7 status: o que veio do banco por cima do padrão. Assim um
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

    config[status] = {
      enabled:
        typeof entry.enabled === "boolean" ? entry.enabled : fallback.enabled,
      message:
        typeof entry.message === "string" && entry.message.trim()
          ? entry.message
          : fallback.message
    };
  });

  return config;
};

export const serializeNotificationConfig = (
  input: any
): ServiceOrderNotificationConfig => parseNotificationConfig(JSON.stringify(input || {}));

const formatMoney = (value: any): string => {
  const parsed = parseFloat(value);
  const number = Number.isFinite(parsed) ? parsed : 0;
  return number.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
};

const formatDate = (value: any): string => {
  if (!value) return "a combinar";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "a combinar" : format(date, "dd/MM/yyyy");
};

export const renderNotificationMessage = (
  template: string,
  serviceOrder: ServiceOrder
): string => {
  const equipment = [
    serviceOrder.equipmentType,
    serviceOrder.brand,
    serviceOrder.model
  ]
    .filter(part => part && String(part).trim())
    .join(" ");

  const values: Record<string, string> = {
    numero: String(serviceOrder.number || 0).padStart(4, "0"),
    cliente: serviceOrder.customerName || serviceOrder.contact?.name || "",
    status: statusLabel(serviceOrder.status),
    equipamento: equipment || "seu equipamento",
    marca: serviceOrder.brand || "",
    modelo: serviceOrder.model || "",
    previsao: formatDate(serviceOrder.deliveryForecast),
    total: formatMoney(serviceOrder.totalValue),
    /*
     * Link publico de acompanhamento.
     *
     * Sem FRONTEND_URL configurada o link sairia como "undefined/os/abc" —
     * pior do que nao sair. Nesse caso a variavel vira vazio, e a frase perde
     * o link mas continua fazendo sentido.
     *
     * O.S. gravada antes desta migration nao tem token; idem.
     */
    link:
      process.env.FRONTEND_URL && serviceOrder.publicToken
        ? `${process.env.FRONTEND_URL.replace(/\/+$/, "")}/os/${
            serviceOrder.publicToken
          }`
        : ""
  };

  return template
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name) =>
      values[name] !== undefined ? values[name] : match
    )
    .trim();
};
