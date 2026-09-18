import { Request, Response } from "express";
import AppError from "../errors/AppError";
import Whatsapp from "../models/Whatsapp";
import ConsultarOsDoCrmService from "../services/ServiceOrderServices/ConsultarOsDoCrmService";

/**
 * GET /api/os?telefone=5531...[&numero=12]
 *
 * A consulta do agente às O.S. criadas NO CRM. É uma integração à parte da
 * consulta ao InforOS (`GET /api/service-orders`, `MaposController`), por
 * decisão do Fabio em 2026-09-18 — aquele caminho é o da RaphaTech e não foi
 * tocado. O CONTRATO da resposta é o mesmo (`ok`/`os`/`lista`/`total`/
 * `motivo`/`mensagem`), para o agente não precisar de um segundo vocabulário.
 *
 * `tokenAuth` = Bearer com o token da conexão ou o token de API: a empresa
 * sai dele, nunca da query string — aceitar `companyId` daí transformaria um
 * token qualquer num consultor de O.S. de todos os clientes do CRM. Lembre
 * que `tokenAuth` substitui `req.params` por `{ whatsappId }`.
 *
 * | pedido | resposta |
 * |---|---|
 * | com `numero` | aquela O.S., se for do telefone que perguntou |
 * | sem `numero` | as O.S. daquele telefone (5 mais recentes + total) |
 */
export const consultarViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { numero, telefone } = req.query as {
    numero?: string;
    telefone?: string;
  };

  const conexao = await Whatsapp.findByPk(whatsappId);
  if (!conexao) throw new AppError("ERR_NO_WAPP_FOUND", 404);

  // O telefone é a TRAVA da busca por número e o CRITÉRIO da busca sem ele.
  if (!telefone) {
    return res.status(400).json({
      ok: false,
      motivo: "telefone_obrigatorio",
      mensagem:
        "Informe o telefone de quem está perguntando: a O.S. só é devolvida ao próprio dono."
    });
  }

  const r = await ConsultarOsDoCrmService({
    companyId: conexao.companyId,
    numero,
    telefone
  });

  if (r.ok) {
    return res.json(
      r.os ? { ok: true, os: r.os } : { ok: true, lista: r.lista, total: r.total }
    );
  }

  // "nao_encontrada" cobre a O.S. que não existe E a que é de outra pessoa,
  // de propósito — ver o serviço.
  const mensagens: Record<string, string> = {
    nao_encontrada:
      "Não encontrei essa O.S. no cadastro deste telefone. Confira o número.",
    sem_os_no_telefone:
      "Não encontrei nenhuma ordem de serviço registrada neste telefone."
  };

  return res.json({
    ok: false,
    motivo: r.motivo,
    mensagem: mensagens[r.motivo || ""] || "Não consegui consultar a O.S."
  });
};
