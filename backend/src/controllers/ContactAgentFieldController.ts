import { Request, Response } from "express";
import AppError from "../errors/AppError";
import Setting from "../models/Setting";
import SetContactAgentFieldsService from "../services/ContactAgentFieldServices/SetContactAgentFieldsService";
import ShowFichaService from "../services/ContactAgentFieldServices/ShowFichaService";
import SalvarFichaPeloPainelService from "../services/ContactAgentFieldServices/SalvarFichaPeloPainelService";
import ListaDeCamposService from "../services/ContactAgentFieldServices/ListaDeCamposService";
import { EnviarListaAoAgenteService } from "../services/ContactAgentFieldServices/EnviarFichaAoAgenteService";
import {
  CAMPOS_SUGERIDOS,
  normalizarListaDeCampos
} from "../services/ContactAgentFieldServices/fichaDoAgente";

/**
 * API externa (token da CONEXÃO): o agente de IA grava o que aprendeu.
 *
 * POST /api/leads/ficha
 * headers: Authorization: Bearer <TOKEN DA CONEXÃO>
 * body: { number?, contactId?, fields: { "Endereço": "Rua X, 20" } }
 *
 * Devolve a ficha INTEIRA, com `pinned` em cada campo — é assim que o agente
 * descobre o que a equipe fixou sem precisar de uma segunda chamada.
 */
export const setViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { number, contactId, fields } = req.body as {
    number?: string;
    contactId?: number;
    fields: any;
  };

  if (!fields || typeof fields !== "object") {
    throw new AppError("Informe os campos em 'fields'", 400);
  }
  if (!number && !contactId) {
    throw new AppError("Informe 'number' ou 'contactId'", 400);
  }

  const resultado = await SetContactAgentFieldsService({
    whatsappId,
    number,
    contactId,
    fields
  });

  return res.status(200).json(resultado);
};

// GET /contacts/:contactId/agent-fields — a ficha, para a gaveta do ticket.
export const show = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const { contactId } = req.params;

  const ficha = await ShowFichaService(Number(contactId), companyId);
  return res.json(ficha);
};

// PUT /contacts/:contactId/agent-fields — uma pessoa fixa o que sabe.
export const save = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: userId } = req.user;
  const { contactId } = req.params;
  const { campos } = req.body as { campos: Array<{ name: string; value: string }> };

  if (!Array.isArray(campos)) {
    throw new AppError("Informe 'campos' como uma lista", 400);
  }

  const resultado = await SalvarFichaPeloPainelService({
    contactId: Number(contactId),
    companyId,
    userId: Number(userId),
    campos
  });

  return res.status(200).json(resultado);
};

// GET /agent-fields/list — a lista de campos da empresa (+ a sugerida).
export const listaIndex = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const lista = await ListaDeCamposService(companyId);
  return res.json({ lista, sugeridos: CAMPOS_SUGERIDOS });
};

// PUT /agent-fields/list — só admin, como todo o resto de Configurações.
export const listaUpdate = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { lista } = req.body as { lista: unknown[] };
  if (!Array.isArray(lista)) {
    throw new AppError("Informe 'lista' como uma lista de nomes", 400);
  }

  const limpa = normalizarListaDeCampos(lista);

  // Tirar um campo da lista NÃO apaga o que já está gravado nele: o
  // `ShowFichaService` continua mostrando o valor no fim da ficha. Apagar
  // destruiria o que uma pessoa digitou por causa de uma edição na
  // configuração, sem aviso nenhum.
  const [setting] = await Setting.findOrCreate({
    where: { companyId, key: "agentFieldList" },
    defaults: {
      companyId,
      key: "agentFieldList",
      value: JSON.stringify(limpa)
    } as any
  });
  await setting.update({ value: JSON.stringify(limpa) });

  // O agente precisa saber os nomes para poder preencher o primeiro campo —
  // ver o comentário em `EnviarListaAoAgenteService`. Silencioso: erro do
  // agente não faz o "Salvar" desta tela parecer que falhou.
  await EnviarListaAoAgenteService(companyId, limpa);

  return res.json({ lista: limpa });
};
