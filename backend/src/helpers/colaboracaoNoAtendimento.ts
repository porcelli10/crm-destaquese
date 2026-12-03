/**
 * Participantes do atendimento e nota interna na conversa (2026-12-04).
 *
 * Regras puras — sem banco — para serem testáveis e lidas igual pelo
 * controller, pelo socket e pela lista.
 */

/** Liga "Adicionar participante". Só "enabled" liga; ausente = desligado. */
export const CHAVE_PARTICIPANTES = "participantesNoAtendimento";

/** Liga o botão "Nota interna" no campo da conversa e as notas entre as mensagens. */
export const CHAVE_NOTA_INTERNA = "notaInternaNaConversa";

export const ligado = (valor: string | null | undefined): boolean =>
  valor === "enabled";

/** Teto: acima disso é a equipe toda, e para isso existe "Ver todas as conversas". */
export const MAX_PARTICIPANTES = 10;

interface QuemPede {
  usuarioId: number;
  perfil?: string | null;
  /** Admin ou "Ver todas as conversas" no cadastro. */
  veTodas?: boolean;
}

/**
 * Quem adiciona participante: o dono do atendimento (o vendedor responsável),
 * o admin e quem enxerga todas as conversas (o supervisor). Um participante
 * não convida outros — senão a conversa vira de ninguém.
 */
export const podeAdicionarParticipante = (
  donoId: number | null | undefined,
  quem: QuemPede
): boolean => {
  if (quem.perfil === "admin" || quem.veTodas) return true;
  return !!donoId && Number(donoId) === Number(quem.usuarioId);
};

/** Remover: quem pode adicionar, e o próprio participante saindo. */
export const podeRemoverParticipante = (
  donoId: number | null | undefined,
  participanteId: number,
  quem: QuemPede
): boolean =>
  Number(participanteId) === Number(quem.usuarioId) ||
  podeAdicionarParticipante(donoId, quem);

/** O título do aviso da nota: autor e o começo do texto, numa linha. */
export const tituloDoAvisoDaNota = (
  autor: string | null | undefined,
  nota: string
): string => {
  const texto = String(nota || "").replace(/\s+/g, " ").trim();
  const curto = texto.length > 100 ? `${texto.slice(0, 99)}…` : texto;
  return `Nota interna de ${autor || "um colega"}: ${curto}`;
};

/**
 * Quem recebe o aviso de uma nota: o dono e os participantes, menos quem
 * escreveu. Ids repetidos e inválidos saem.
 */
export const destinatariosDaNota = (
  donoId: number | null | undefined,
  participantes: number[],
  autorId: number
): number[] => {
  const todos = [donoId, ...participantes]
    .map(id => Number(id))
    .filter(id => Number.isInteger(id) && id > 0 && id !== Number(autorId));
  return Array.from(new Set(todos));
};
