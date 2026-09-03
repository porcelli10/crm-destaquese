import { Request, Response } from "express";

import AppError from "../errors/AppError";
import Whatsapp from "../models/Whatsapp";
import BuscarOsService from "../services/MaposServices/BuscarOsService";
import * as MaposIntegrationService from "../services/MaposServices/MaposIntegrationService";

const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
};

/**
 * GET /api/service-orders?telefone=5531...[&numero=386]
 *
 * A consulta que o agente de IA faz sobre a Ordem de Serviço.
 *
 * São DUAS perguntas na mesma rota, e o que as separa é o `numero`:
 *
 * | | |
 * |---|---|
 * | com `numero` | aquela O.S., conferindo que ela é do telefone que perguntou |
 * | **sem `numero`** | **as O.S. daquele telefone** — o cliente que não sabe o número |
 *
 * Rota só, e não uma segunda: o `telefone`, a integração da empresa, o mapa de
 * frases e a régua de dono são os mesmos nas duas. Duas rotas divergiriam
 * justamente na régua de dono, que é a que não pode divergir.
 *
 * `tokenAuth` (Bearer = token da CONEXÃO), como `/api/products/search`. **Não
 * existe `companyId` na query string de propósito**: aceitá-lo transformaria
 * um token qualquer numa chave para as O.S. de todos os clientes do CRM.
 *
 * Lembre que o `tokenAuth` SUBSTITUI o `req.params` inteiro por
 * `{ whatsappId }` — por isso tudo vem de `req.query`.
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

  /*
   * O telefone é OBRIGATÓRIO, e o `numero` é que é opcional.
   *
   * Na busca por número ele é a TRAVA: sem ele a rota devolveria qualquer O.S.
   * pelo número, e os números são sequenciais — viraria um consultor de O.S.
   * alheia. Na busca sem número ele é o CRITÉRIO, ou seja, a rota não tem o
   * que fazer sem ele. Ver `ehDoTelefone` e `porTelefone`.
   */
  if (!telefone) {
    return res.status(400).json({
      ok: false,
      motivo: "telefone_obrigatorio",
      mensagem:
        "Informe o telefone de quem está perguntando: a O.S. só é devolvida ao próprio dono."
    });
  }

  const r = await BuscarOsService({
    companyId: conexao.companyId,
    numero,
    telefone
  });

  /*
   * A busca por número devolve `os`; a por telefone devolve `lista` + `total`.
   *
   * O `os` continua saindo com o MESMO nome e formato de antes, e é isso que
   * faz a rota degradar com segurança: um agente com bundle antigo sempre
   * manda o `numero` (ele é obrigatório no schema da ferramenta dele), então
   * cai no caminho de sempre e não vê diferença.
   */
  if (r.ok) {
    return res.json(
      r.os ? { ok: true, os: r.os } : { ok: true, lista: r.lista, total: r.total }
    );
  }

  /*
   * A frase vai pronta para o agente repetir. "nao_encontrada" cobre a O.S.
   * que não existe E a que é de outra pessoa, de propósito — ver o serviço.
   *
   * "sem_os_no_telefone" é o oposto e pode ser dito sem receio: quem pergunta
   * só alcança o PRÓPRIO número, então não há o que confirmar sobre ninguém.
   */
  const mensagens: Record<string, string> = {
    sem_integracao: "Esta loja ainda não conectou o InforOS.",
    desligada: "A consulta de O.S. está desligada para esta loja.",
    nao_encontrada:
      "Não encontrei essa O.S. no cadastro deste telefone. Confira o número.",
    sem_os_no_telefone:
      "Não encontrei nenhuma ordem de serviço registrada neste telefone.",
    erro_no_inforos:
      "Não consegui consultar o sistema da loja agora. Tente de novo em alguns minutos."
  };

  return res.json({
    ok: false,
    motivo: r.motivo,
    mensagem: mensagens[r.motivo || ""] || "Não consegui consultar a O.S."
  });
};

/** GET /mapos-integration */
export const index = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  return res.json({
    integracao: await MaposIntegrationService.mostrar(req.user.companyId)
  });
};

/** PUT /mapos-integration */
export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  const { baseUrl, email, password, active } = req.body;

  return res.json(
    await MaposIntegrationService.salvar({
      companyId: req.user.companyId,
      baseUrl,
      email,
      password,
      active
    })
  );
};

/** DELETE /mapos-integration */
export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  await MaposIntegrationService.remover(req.user.companyId);

  return res.json({ ok: true });
};

/** POST /mapos-integration/test */
export const test = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  return res.json(await MaposIntegrationService.testar(req.user.companyId));
};
