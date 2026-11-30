import { format } from "date-fns";
import ServiceOrder from "../../models/ServiceOrder";
import { statusLabel } from "./serviceOrderStatus";

/**
 * O que cada variável da Ordem de Serviço vale — `{{numero}}`, `{{cliente}}`,
 * `{{total}}`, `{{link}}`…
 *
 * ## Uma implementação, dois leitores
 *
 * Ela morava dentro de `renderNotificationMessage`, servindo só ao aviso
 * automático de mudança de status. Saiu quando o envio da O.S. fora da janela
 * de 24h passou a precisar dos MESMOS valores para preencher os `{{n}}` do
 * template aprovado na Meta.
 *
 * Duas cópias divergiriam justamente no que ninguém confere: o aviso dizendo
 * "R$ 250,00" e o template dizendo "250" para a mesma O.S., ou o link com barra
 * a mais num e não no outro. E a divergência apareceria na frente do cliente.
 */
export const VARIAVEIS_DA_OS = [
  { key: "{{numero}}", label: "Número da O.S. (0001)" },
  { key: "{{cliente}}", label: "Nome do cliente" },
  { key: "{{primeiro_nome}}", label: "Primeiro nome do cliente (Maria)" },
  { key: "{{status}}", label: "Situação atual (Em avaliação, Concluído...)" },
  { key: "{{equipamento}}", label: "Equipamento, marca e modelo" },
  { key: "{{marca}}", label: "Marca" },
  { key: "{{modelo}}", label: "Modelo" },
  { key: "{{previsao}}", label: "Previsão de entrega" },
  { key: "{{total}}", label: "Valor total" },
  { key: "{{link}}", label: "Link para o cliente acompanhar a O.S." },
  { key: "{{retirada_ate}}", label: "Data limite para retirar (90 dias depois de pronta)" }
];

/** Só os nomes, sem as chaves — é o que o seletor de variável do template usa. */
export const NOMES_DAS_VARIAVEIS = VARIAVEIS_DA_OS.map(v =>
  v.key.replace(/[{}]/g, "")
);

/*
 * Texto gravado TODO em maiúsculas (cadastro de sistema antigo: "CAMERA NIKON
 * D750", "RAPHAEL NEGRI MORDENTE") vira "Camera Nikon D750" na mensagem ao
 * cliente. Só mexe quando não há NENHUMA minúscula: "iPhone 13" ou "Galaxy
 * A03" ficam como a loja escreveu. Palavra com dígito (D750, A03, 5D) fica.
 */
export const suavizarMaiusculas = (texto: string): string => {
  const t = String(texto || "");
  if (!/[A-ZÀ-Ý]/.test(t) || /[a-zà-ÿ]/.test(t)) return t;
  return t
    .split(/(\s+)/)
    .map(p => (/\d/.test(p) || !p.trim() ? p : p.charAt(0) + p.slice(1).toLowerCase()))
    .join("");
};

/** Primeiro nome, com só a inicial maiúscula: "RAPHAEL NEGRI" → "Raphael". */
export const primeiroNome = (nome: string): string => {
  const p = String(nome || "").trim().split(/\s+/)[0] || "";
  return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : "";
};

const formatMoney = (value: any): string => {
  const parsed = parseFloat(value);
  const number = Number.isFinite(parsed) ? parsed : 0;
  return number.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
};

/*
 * A previsão de entrega é um DIA: vem de <input type="date"> e é gravada à
 * meia-noite UTC. Formatada no fuso do servidor (Brasil, UTC−3) virava o dia
 * ANTERIOR — o PDF e o aviso diziam 02/12 para uma entrega combinada em 03/12
 * (achado em 2026-11-30, teste local da Rapha Tech; valia para toda a base).
 * Meia-noite UTC exata = dia do calendário, lido pelas partes UTC; qualquer
 * outro instante segue no fuso local, como sempre.
 */
export const formatarDiaGravado = (value: any): string | null => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const meiaNoiteUtc =
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0;
  if (meiaNoiteUtc) {
    const [a, m, d] = date.toISOString().slice(0, 10).split("-");
    return `${d}/${m}/${a}`;
  }
  return format(date, "dd/MM/yyyy");
};

const formatDate = (value: any): string => formatarDiaGravado(value) || "a combinar";

/**
 * O link público de acompanhamento.
 *
 * Sem `FRONTEND_URL` configurada ele sairia como "undefined/os/abc" — pior do
 * que não sair. Nesse caso a variável vira VAZIO, e a frase perde o link mas
 * continua fazendo sentido. O.S. gravada antes da migration do token não tem
 * `publicToken`; idem.
 */
export const linkPublicoDaOs = (serviceOrder: ServiceOrder): string =>
  process.env.FRONTEND_URL && serviceOrder.publicToken
    ? `${process.env.FRONTEND_URL.replace(/\/+$/, "")}/os/${
        serviceOrder.publicToken
      }`
    : "";

export const valoresDaOs = (
  serviceOrder: ServiceOrder
): Record<string, string> => {
  const equipment = [
    serviceOrder.equipmentType,
    serviceOrder.brand,
    serviceOrder.model
  ]
    .filter(part => part && String(part).trim())
    .map(part => suavizarMaiusculas(String(part)))
    .join(" ");
  const nomeDoCliente = serviceOrder.customerName || serviceOrder.contact?.name || "";

  return {
    numero: String(serviceOrder.number || 0).padStart(4, "0"),
    cliente: suavizarMaiusculas(nomeDoCliente),
    primeiro_nome: primeiroNome(nomeDoCliente),
    status: statusLabel(serviceOrder.status),
    equipamento: equipment || "seu equipamento",
    marca: suavizarMaiusculas(serviceOrder.brand || ""),
    modelo: suavizarMaiusculas(serviceOrder.model || ""),
    previsao: formatDate(serviceOrder.deliveryForecast),
    total: formatMoney(serviceOrder.totalValue),
    link: linkPublicoDaOs(serviceOrder),
    // 90 dias corridos depois de pronta (concluída): o prazo de abandono da
    // régua de lembretes. Sem data de conclusão, vazio.
    retirada_ate: serviceOrder.closedAt
      ? formatDate(new Date(new Date(serviceOrder.closedAt).getTime() + 90 * 24 * 60 * 60 * 1000))
      : ""
  };
};

export default valoresDaOs;
