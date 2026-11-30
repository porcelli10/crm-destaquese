import express from "express";
import tokenAuth from "../middleware/tokenAuth";
import isAuth from "../middleware/isAuth";
import * as TicketCustomFieldController from "../controllers/TicketCustomFieldController";
import * as KanbanMoveController from "../controllers/KanbanMoveController";

const kanbanCustomFieldRoutes = express.Router();

// API externa: define campos personalizados de um card (ticket).
// Autenticação via header "Authorization: Bearer <TOKEN DA CONEXÃO>".
kanbanCustomFieldRoutes.post(
  "/api/kanban/custom-fields",
  tokenAuth,
  TicketCustomFieldController.setViaApi
);

// API externa: move um card para uma coluna do pipeline.
kanbanCustomFieldRoutes.post(
  "/api/kanban/move",
  tokenAuth,
  KanbanMoveController.moveViaApi
);

// API externa: CRIA um card (contato + atendimento + coluna) — o passo
// anterior ao /move, que só move o que já existe.
kanbanCustomFieldRoutes.post(
  "/api/kanban/card",
  tokenAuth,
  KanbanMoveController.createViaApi
);

// API externa: todos os cards de um funil (coluna, valor, etiquetas) — sync da carteira.
kanbanCustomFieldRoutes.get(
  "/api/kanban/cards",
  tokenAuth,
  KanbanMoveController.listCardsViaApi
);

// API externa: valor e etiquetas comuns de UM card pelo ticketId.
kanbanCustomFieldRoutes.post(
  "/api/kanban/card/update",
  tokenAuth,
  KanbanMoveController.updateCardViaApi
);

// API externa: puxa as informações do lead (id, coluna, número, nome).
kanbanCustomFieldRoutes.get(
  "/api/kanban/lead",
  tokenAuth,
  KanbanMoveController.getLeadViaApi
);

// API externa: as colunas do funil (ordem do quadro) — para o painel do agente
// "puxar colunas do CRM" em vez de digitar nome de coluna.
kanbanCustomFieldRoutes.get(
  "/api/kanban/columns",
  tokenAuth,
  KanbanMoveController.listColumnsViaApi
);
// API externa: o PAPEL de uma coluna para os relatórios (agendado / não
// compareceu / fechamento / perdido / outra coisa). Corpo: { tagId, papel }.
// É o que o Rafael chama quando o cliente responde no grupo (09/10/2026).
kanbanCustomFieldRoutes.post(
  "/api/kanban/columns/papel",
  tokenAuth,
  KanbanMoveController.setColumnRoleViaApi
);

// API externa: o funil com números (cards/tempo por coluna, automações e execuções, ganho/perda).
kanbanCustomFieldRoutes.get(
  "/api/kanban/funnel",
  tokenAuth,
  KanbanMoveController.funnelViaApi
);

// API externa (ESCRITA, bloco 3): criar coluna, automação e template — o Rafael chama depois do "sim" do Fábio.
kanbanCustomFieldRoutes.post("/api/kanban/columns", tokenAuth, KanbanMoveController.createColumnViaApi);
// API externa (29/10): excluir coluna — mesmas guardas do painel (Suporte travado, coluna com card só com moveTo).
kanbanCustomFieldRoutes.delete("/api/kanban/columns", tokenAuth, KanbanMoveController.deleteColumnViaApi);
kanbanCustomFieldRoutes.post("/api/kanban/automations", tokenAuth, KanbanMoveController.createAutomationViaApi);
kanbanCustomFieldRoutes.post("/api/kanban/templates", tokenAuth, KanbanMoveController.createTemplateViaApi);
kanbanCustomFieldRoutes.post("/api/kanban/funnels", tokenAuth, KanbanMoveController.createMessageFunnelViaApi);
// 25/11/2026: leitura dos funis de mensagem (passos, template e variáveis) — conferir o que a coluna manda.
kanbanCustomFieldRoutes.get("/api/kanban/funnels", tokenAuth, KanbanMoveController.listMessageFunnelsViaApi);
// 30/11/2026: troca o template dos passos de um funil — só por template APROVADO na conexão (caso CB iPhones).
kanbanCustomFieldRoutes.post("/api/kanban/funnels/template", tokenAuth, KanbanMoveController.swapFunnelTemplateViaApi);
// 26/10/2026: o modelo de pipeline inteiro (colunas + automações + templates da Meta) — o Rafael monta o funil padrão
// do cliente novo; é o "Aplicar modelo" do painel pela API.
kanbanCustomFieldRoutes.post("/api/kanban/templates/apply", tokenAuth, KanbanMoveController.applyTemplateViaApi);
// Botão "Recuperação de orçamento" do agente (16/10/2026): pré-requisitos, status dos templates e desligar/religar automação.
kanbanCustomFieldRoutes.get("/api/kanban/connection", tokenAuth, KanbanMoveController.connectionInfoViaApi);
kanbanCustomFieldRoutes.get("/api/kanban/templates", tokenAuth, KanbanMoveController.listTemplatesViaApi);
kanbanCustomFieldRoutes.post("/api/kanban/automations/active", tokenAuth, KanbanMoveController.setAutomationActiveViaApi);

// API externa: o agente de IA finaliza a conversa que resolveu (16/11/2026).
kanbanCustomFieldRoutes.post("/api/tickets/finalizar-ia", tokenAuth, KanbanMoveController.finalizarPelaIaViaApi);

// API externa: últimas mensagens do card com o `ack` (entrega do WhatsApp).
kanbanCustomFieldRoutes.get(
  "/api/kanban/messages",
  tokenAuth,
  KanbanMoveController.listMessagesViaApi
);

// Uso interno (painel): os campos INTEIROS de vários cards, para a planilha
// da coluna do Kanban. Antes de "/:ticketId", senão "lote" vira um id.
kanbanCustomFieldRoutes.post(
  "/ticket-custom-fields/lote",
  isAuth,
  TicketCustomFieldController.lote
);

// Uso interno (painel): listar/editar/remover campos de um card.
kanbanCustomFieldRoutes.get(
  "/ticket-custom-fields/:ticketId",
  isAuth,
  TicketCustomFieldController.index
);

kanbanCustomFieldRoutes.post(
  "/ticket-custom-fields/:ticketId",
  isAuth,
  TicketCustomFieldController.upsert
);

kanbanCustomFieldRoutes.delete(
  "/ticket-custom-fields/:id",
  isAuth,
  TicketCustomFieldController.remove
);

export default kanbanCustomFieldRoutes;
