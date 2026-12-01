import { Request, Response } from "express";
import {
  LerConfigCrmViaApi, VoltaAutomaticaViaApi, TextoAutomacaoViaApi, EtiquetaViaApi, MensagensConexaoViaApi
} from "../services/TicketServices/ConfigCrmViaApiService";

/*
 * Configuração do CRM pela API externa (token da conexão), 01/12/2026 — o Rafael executa os pedidos de configuração
 * dos grupos dos clientes; um 2º agente confere antes. O tokenAuth troca req.params por { whatsappId }.
 */
const conexao = (req: Request) => Number((req.params as unknown as { whatsappId: number }).whatsappId);

export const lerConfig = async (req: Request, res: Response): Promise<Response> =>
  res.status(200).json(await LerConfigCrmViaApi(conexao(req)));

export const voltaAutomatica = async (req: Request, res: Response): Promise<Response> =>
  res.status(200).json(await VoltaAutomaticaViaApi(conexao(req), req.body || {}));

export const textoAutomacao = async (req: Request, res: Response): Promise<Response> =>
  res.status(200).json(await TextoAutomacaoViaApi(conexao(req), req.body || {}));

export const etiqueta = async (req: Request, res: Response): Promise<Response> =>
  res.status(200).json(await EtiquetaViaApi(conexao(req), req.body || {}));

export const mensagensConexao = async (req: Request, res: Response): Promise<Response> =>
  res.status(200).json(await MensagensConexaoViaApi(conexao(req), req.body || {}));
