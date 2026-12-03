import { Op, literal } from "sequelize";

/**
 * O que um atendente enxerga quando o "Mostrar todos" está desligado.
 *
 * ## O que estava faltando
 *
 * A régua era `meus OU pendentes`. Atendimento **`open` sem dono** não é
 * nenhum dos dois — e some da tela de todo mundo.
 *
 * Não é caso de canto: nesta operação quem aceita costuma ser o **eco da
 * Coexistência** (`AcceptTicketFromPhoneReply`), o atendente responde pelo
 * celular e o eco **não traz identidade**. O ticket vira `open` com `userId`
 * nulo e desaparece. Medido em 2026-09-01: **2.763 atendimentos** nesse estado
 * em 16 empresas — 471 na Referência Cell, 463 na Heisentech, 86 na Ritech.
 *
 * E o "Mostrar todos" nasce DESLIGADO, então isso não atingia só o atendente
 * comum: com o interruptor no padrão, nem o admin via.
 *
 * ## O FRONTEND já concordava — quem discordava era o servidor
 *
 * `TicketsListCustom.shouldUpdateTicket` sempre aceitou o ticket sem dono
 * (`!ticket.userId || ticket.userId === user?.id || showAll`). Ou seja, o
 * atendimento sem dono **chegava ao vivo pelo socket e sumia no F5**, porque a
 * API não o devolvia. É o pior formato de divergência: some sozinho, e ninguém
 * consegue reproduzir.
 *
 * ## Uma implementação, três chamadores
 *
 * A régua estava escrita em três lugares — a lista e o Kanban (duas vezes, a
 * segunda dentro do ramo de "só não lidos"). Corrigir dois e esquecer o
 * terceiro faria o mesmo atendimento aparecer na lista e sumir no quadro, sem
 * erro em lugar nenhum.
 *
 * ## O que ela NÃO afrouxa
 *
 * Continua fora o atendimento **de outra pessoa**: `userId` de alguém que não
 * é você só aparece com o "Mostrar todos", que é `tickets-manager:showall` e
 * só o admin tem. O que entra é o que não é de ninguém — e trabalho sem dono é
 * da equipe, não de um.
 */
/**
 * O atendimento em que a pessoa é PARTICIPANTE também entra (2026-12-04): o
 * técnico adicionado pelo vendedor precisa achar a conversa na lista dele,
 * sem virar dono. Subconsulta pelo índice `ticket_participants_user`; o id
 * passa por `Number` antes de entrar no SQL cru.
 */
export const condicaoDeParticipante = (userId: number | string) => ({
  id: {
    [Op.in]: literal(
      `(SELECT "ticketId" FROM "TicketParticipants" WHERE "userId" = ${Number(userId) || 0})`
    )
  }
});

export const recorteDoAtendente = (userId: number | string) => ({
  [Op.or]: [
    { userId },
    { userId: null },
    { status: "pending" },
    condicaoDeParticipante(userId)
  ]
});

export default recorteDoAtendente;
