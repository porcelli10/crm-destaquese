import { Request, Response } from "express";

import ContatoDaConversaService from "../services/ExtensaoWhatsappServices/ContatoDaConversaService";

// GET /extensao/conversa?telefone=… | ?contactId=… — o painel da extensão do
// WhatsApp Web. A empresa vem do token, nunca da query.
export const conversa = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const { telefone, contactId } = req.query as { telefone?: string; contactId?: string };

  const resultado = await ContatoDaConversaService({
    companyId,
    telefone,
    contactId: Number(contactId) || undefined
  });

  return res.json(resultado);
};
