import express from "express";

import isAuth from "../middleware/isAuth";
import * as NtfyController from "../controllers/NtfyController";

const ntfyRoutes = express.Router();

/*
 * A configuração tem prefixo próprio (`/ntfy/...`), então não há risco de a
 * palavra virar um `:id` — a armadilha já documentada em "logo",
 * "notifications" e "board". A permissão de admin é conferida no controller,
 * junto do dado.
 */
ntfyRoutes.get("/ntfy/integration", isAuth, NtfyController.mostrar);
ntfyRoutes.put("/ntfy/integration", isAuth, NtfyController.salvar);
ntfyRoutes.delete("/ntfy/integration", isAuth, NtfyController.remover);
ntfyRoutes.post("/ntfy/integration/test", isAuth, NtfyController.testar);
ntfyRoutes.post("/ntfy/integration/topic", isAuth, NtfyController.gerarTopico);

/*
 * O botão do Kanban e o item do menu ⋮ chamam ESTA rota — uma só, porque a
 * pergunta é a mesma nos dois lugares: "manda o número deste atendimento para
 * o meu celular". Dois endereços divergiriam no dia em que um ganhasse uma
 * condição a mais.
 *
 * É um sub-caminho de `/tickets/:ticketId`, como `/unread` e `/pdf` — não
 * colide com nada.
 */
ntfyRoutes.post("/tickets/:ticketId/ntfy", isAuth, NtfyController.avisar);

export default ntfyRoutes;
