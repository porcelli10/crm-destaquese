import { CANAL_COM_JANELA, JANELA_MS } from "./janelaDeConversa";

/**
 * Filtro "Janela" da lista de atendimentos: aberta · acabando · fechada.
 *
 * Os três estados são os do indicador do card (`estadoDaJanela` no frontend) e
 * são EXCLUSIVOS: uma conversa com 3h de sobra é "acabando", não "aberta". Com
 * recortes que se sobrepõem, a contagem de um somaria a do outro e a pílula
 * deixaria de responder "quantas estão em risco agora".
 *
 * O limiar de 6h é o mesmo do frontend (`ALERTA_MS`). Os dois arquivos não
 * podem se importar (builds separados); o valor é fixo e está escrito dos dois
 * lados pelo mesmo motivo de `JANELA_MS`.
 *
 * Só atendimentos do canal oficial entram, em qualquer dos três: nos outros
 * canais não há janela, e listá-los como "fechada" afirmaria um bloqueio que
 * não existe.
 */
export const ALERTA_MS = 6 * 60 * 60 * 1000;

export type FiltroDeJanela = "aberta" | "acabando" | "fechada";

export const FILTROS_DE_JANELA: FiltroDeJanela[] = [
  "aberta",
  "acabando",
  "fechada"
];

export const ehFiltroDeJanela = (valor: unknown): valor is FiltroDeJanela =>
  typeof valor === "string" &&
  (FILTROS_DE_JANELA as string[]).includes(valor);

/**
 * Condição SQL (para `literal`) sobre o alias `"Ticket"`, ou `null` quando o
 * filtro não vale. Tudo que entra na string é número vindo do código: o
 * `companyId` é conferido, e o filtro só passa pela lista fechada acima.
 *
 * "Última mensagem do cliente" é subconsulta correlacionada sobre
 * `(companyId, ticketId)`, o índice da tabela: custa as mensagens de UM
 * atendimento por linha candidata, não uma varredura.
 */
export const condicaoDeJanela = (
  filtro: unknown,
  companyId: unknown
): string | null => {
  if (!ehFiltroDeJanela(filtro)) return null;
  if (!Number.isInteger(Number(companyId))) return null;

  const empresa = Number(companyId);
  const janela = Math.round(JANELA_MS / 1000);
  const limiteDoAlerta = Math.round((JANELA_MS - ALERTA_MS) / 1000);

  const ultima = `(SELECT MAX(m."createdAt") FROM "Messages" m WHERE m."companyId" = ${empresa} AND m."ticketId" = "Ticket"."id" AND m."fromMe" = false AND m."createdAt" >= (SELECT w2."createdAt" FROM "Whatsapps" w2 WHERE w2."id" = "Ticket"."whatsappId"))`;
  const canal = `"Ticket"."whatsappId" IN (SELECT w."id" FROM "Whatsapps" w WHERE w."companyId" = ${empresa} AND w."channel" = '${CANAL_COM_JANELA}')`;

  const estado = {
    aberta: `${ultima} > NOW() - INTERVAL '${limiteDoAlerta} seconds'`,
    acabando: `${ultima} > NOW() - INTERVAL '${janela} seconds' AND ${ultima} <= NOW() - INTERVAL '${limiteDoAlerta} seconds'`,
    // Sem nenhuma entrada a janela está fechada — a mesma regra de `janelaAberta`.
    fechada: `(${ultima} IS NULL OR ${ultima} <= NOW() - INTERVAL '${janela} seconds')`
  }[filtro];

  return `${canal} AND ${estado}`;
};
