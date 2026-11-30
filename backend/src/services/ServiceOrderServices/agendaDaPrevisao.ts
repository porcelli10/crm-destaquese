import { osEstaEmAndamento, statusLabel } from "./serviceOrderStatus";
import { diaDaPrevisao } from "./lembretesDaOs";
import { primeiroNome, suavizarMaiusculas } from "./valoresDaOs";
import { EventoDoGoogle } from "../../helpers/compromissoDoGoogle";

/**
 * Previsão de entrega da O.S. na agenda Google (2026-11-30, pergunta da Rapha
 * Tech: "quando a gente coloca a data na O.S., ela vai para a agenda
 * automaticamente?").
 *
 * Opcional por empresa (`Settings.osLembretes.equipe.agendaDaPrevisao`,
 * desligado por padrão). Ligado e com a agenda do Google conectada, cada O.S.
 * EM ANDAMENTO com previsão vira um compromisso de DIA INTEIRO naquela data,
 * na mesma agenda que a tela de Agendamentos usa. O id do evento fica em
 * `ServiceOrder.agendaEventoId`, e é só ESSE evento que o CRM mexe depois —
 * os compromissos do agente e os marcados pelo painel nunca são tocados.
 *
 * Aqui mora só a DECISÃO (criar / atualizar / apagar / nada) e o texto do
 * evento, sem banco nem rede, para dar para testar de verdade. Quem fala com o
 * Google é o `AgendaDaPrevisaoService`.
 *
 * ## Compromisso de 1 hora (decisão do Fábio, 2026-11-30)
 *
 * A previsão é um DIA ("entrego quinta"); o compromisso vai para a hora da
 * config (`equipe.agendaHora`, padrão 09:00) e dura 1 hora, no fuso DA AGENDA
 * (`calendarTimeZone`, como os compromissos da tela de Agendamentos). O valor
 * viaja sem fuso e o `timeZone` vai ao lado — converter para `Date` traria o
 * fuso do servidor.
 *
 * ## Sem telefone e sem valor na descrição
 *
 * A agenda costuma ser vista fora do CRM (celular do dono, agenda compartilhada
 * com a equipe, a conta da agência com 80+ agendas). Telefone e valor do
 * orçamento ficam no CRM; na agenda vai o necessário para saber DE QUEM é e
 * COMO está, mais o link para abrir a O.S. no CRM (que pede login).
 */

export interface OsParaAgenda {
  id: number;
  number?: number | null;
  status: string;
  deliveryForecast?: Date | string | null;
  agendaEventoId?: string | null;
  customerName?: string | null;
  equipmentType?: string | null;
  brand?: string | null;
  model?: string | null;
  technicianId?: number | null;
}

export type DecisaoDaAgenda =
  | { acao: "criar"; dia: string }
  | { acao: "atualizar"; dia: string; eventoId: string }
  | { acao: "apagar"; eventoId: string }
  | { acao: "nada"; motivo: string };

/** "Canon EOS R6": marca + modelo; sem eles, o tipo do equipamento. */
export const equipamentoDaAgenda = (os: OsParaAgenda): string => {
  const partes = [os.brand, os.model]
    .map(p => String(p || "").trim())
    .filter(Boolean);
  const texto = partes.length ? partes.join(" ") : String(os.equipmentType || "").trim();
  return suavizarMaiusculas(texto);
};

export const numeroDaOs = (numero?: number | null): string =>
  String(numero || 0).padStart(4, "0");

/** "Entrega O.S. 1083 · Canon EOS R6" (sem equipamento: só "Entrega O.S. 1083"). */
export const tituloDoEvento = (os: OsParaAgenda): string => {
  const equipamento = equipamentoDaAgenda(os);
  const base = `Entrega O.S. ${numeroDaOs(os.number)}`;
  return equipamento ? `${base} · ${equipamento}` : base;
};

/**
 * A descrição: primeiro nome do cliente, técnico, status e o link do CRM.
 * Linha sem valor some (O.S. sem técnico não escreve "Técnico: ").
 */
export const descricaoDoEvento = (
  os: OsParaAgenda,
  extras: { tecnico?: string | null; linkDoCrm?: string | null }
): string => {
  const linhas: string[] = [];
  const cliente = primeiroNome(String(os.customerName || ""));
  if (cliente) linhas.push(`Cliente: ${cliente}`);
  const tecnico = String(extras.tecnico || "").trim();
  if (tecnico) linhas.push(`Técnico: ${tecnico}`);
  linhas.push(`Status: ${statusLabel(os.status)}`);
  const link = String(extras.linkDoCrm || "").trim();
  if (link) linhas.push(`Abrir no CRM: ${link}`);
  linhas.push("", "— Previsão de entrega da O.S., colocada pelo CRM");
  return linhas.join("\n");
};

/** "09:00" + 1 hora → "10:00". A hora já vem validada (no máximo 22:59). */
export const umaHoraDepois = (hora: string): string => {
  const [h, m] = hora.split(":").map(Number);
  return `${String(h + 1).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

/**
 * O evento de 1 hora no dia da previsão. O dia sai do DATE gravado à
 * meia-noite UTC (`diaDaPrevisao`): passar pela hora local do servidor ou do
 * Brasil (UTC-3) jogaria a entrega para a véspera.
 */
export const montarEventoDaPrevisao = (
  os: OsParaAgenda,
  dia: string,
  extras: { tecnico?: string | null; linkDoCrm?: string | null },
  horario: { hora?: string; fuso?: string | null } = {}
): EventoDoGoogle => {
  const hora = horario.hora || "09:00";
  const fuso = horario.fuso || "America/Sao_Paulo";
  return {
    summary: tituloDoEvento(os),
    description: descricaoDoEvento(os, extras),
    start: { dateTime: `${dia}T${hora}:00`, timeZone: fuso },
    end: { dateTime: `${dia}T${umaHoraDepois(hora)}:00`, timeZone: fuso }
  };
};

/**
 * O que, na O.S., aparece no evento. Igual antes e depois de salvar = o evento
 * já está certo e não há por que chamar o Google (editar um item do orçamento
 * não mexe na agenda).
 */
export const assinaturaDaAgenda = (os: OsParaAgenda): string =>
  JSON.stringify([
    diaDaPrevisao(os.deliveryForecast),
    os.status,
    os.number || 0,
    String(os.customerName || ""),
    String(os.brand || ""),
    String(os.model || ""),
    String(os.equipmentType || ""),
    os.technicianId || null
  ]);

/**
 * Criar, atualizar, apagar ou nada. Pura.
 *
 * - Desligado na empresa: nada — com UMA exceção, a faxina do evento que o
 *   próprio CRM criou enquanto estava ligado. Se a O.S. encerrou (ou perdeu a
 *   previsão) depois de a empresa desligar, o compromisso velho apagaria a
 *   oficina com uma entrega que não existe mais. Criar e atualizar, nunca.
 * - Encerrada (concluída / reprovada / sem reparo) ou sem previsão: apaga o
 *   evento, se houver.
 * - Em andamento com previsão: cria se não há evento; atualiza se o que aparece
 *   nele mudou (`antes` ausente = não dá para saber, atualiza).
 * - `excluida`: a O.S. foi apagada — apaga o evento, ligado ou não.
 */
export const decidirAgendaDaPrevisao = ({
  ligado,
  os,
  antes,
  excluida
}: {
  ligado: boolean;
  os: OsParaAgenda;
  antes?: OsParaAgenda | null;
  excluida?: boolean;
}): DecisaoDaAgenda => {
  const eventoId = String(os.agendaEventoId || "").trim();
  const dia = diaDaPrevisao(os.deliveryForecast);
  const vale = !excluida && osEstaEmAndamento(os.status) && Boolean(dia);

  if (!vale) {
    return eventoId
      ? { acao: "apagar", eventoId }
      : { acao: "nada", motivo: "sem evento e nada para marcar" };
  }

  if (!ligado) return { acao: "nada", motivo: "agenda da previsão desligada" };

  if (!eventoId) return { acao: "criar", dia: dia as string };

  if (antes && assinaturaDaAgenda(antes) === assinaturaDaAgenda(os)) {
    return { acao: "nada", motivo: "evento já está em dia" };
  }

  return { acao: "atualizar", dia: dia as string, eventoId };
};
