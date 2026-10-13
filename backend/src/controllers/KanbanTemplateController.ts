import { Request, Response } from "express";

import { getIO } from "../libs/socket";
import AppError from "../errors/AppError";
import { listarModelos } from "../services/KanbanServices/kanbanTemplates";
import ApplyKanbanTemplateService from "../services/KanbanServices/ApplyKanbanTemplateService";

// GET /kanban/templates — catalogo de modelos de pipeline
export const index = async (
  req: Request,
  res: Response
): Promise<Response> => {
  return res.json(listarModelos());
};

// POST /kanban/templates/:templateId/apply — cria as colunas que faltam
export const apply = async (
  req: Request,
  res: Response
): Promise<Response> => {
  /*
   * So admin. Aplicar um modelo cria varias colunas de uma vez e muda o quadro
   * que a equipe inteira olha — e a mesma regua de editar e excluir coluna
   * (`PUT`/`DELETE /tags/:tagId`, que ja exigem admin).
   */
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { templateId } = req.params;
  const { companyId } = req.user;

  const resultado = await ApplyKanbanTemplateService({
    templateId,
    companyId,
    // Em qual funil. Ausente cai no padrão da empresa.
    pipelineId: Number(req.body?.pipelineId) || null,
    // Dados da loja para os templates que levam nome/endereço/link no texto.
    loja:
      req.body?.loja && typeof req.body.loja === "object"
        ? req.body.loja
        : undefined
  });

  /*
   * So avisa quem esta com o quadro aberto se algo mudou de fato. O Kanban
   * recarrega tudo a cada evento `tag`; emitir depois de uma aplicacao que nao
   * criou nada seria trabalho a toa em todas as abas abertas.
   */
  if (resultado.criadas.length) {
    const io = getIO();
    io.to(`company-${companyId}-mainchannel`).emit("tag", {
      action: "create",
      tag: resultado.criadas[resultado.criadas.length - 1]
    });
  }

  return res.status(200).json(resultado);
};
