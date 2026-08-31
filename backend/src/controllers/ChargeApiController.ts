import { Request, Response } from "express";

import AppError from "../errors/AppError";
import Whatsapp from "../models/Whatsapp";
import {
  darBaixa,
  historicoDaCobranca,
  listarCobrancas,
  registrarCobranca,
  validarData
} from "../services/FinancialServices/CobrancasParaApiService";

/**
 * A API de cobranças para o sistema de gestão do cliente.
 *
 * ## A empresa sai da CONEXÃO, e não há como pedir outra
 *
 * Estas rotas passam por `tokenAuth`: o Bearer é o token da conexão, e é dele
 * que sai o `companyId`. Não existe parâmetro de empresa **de propósito** —
 * aceitá-lo transformaria um token qualquer numa chave para o contas a receber
 * de todos os clientes do CRM.
 *
 * ## `tokenAuth` SUBSTITUI o `req.params`
 *
 * Ele troca o `req.params` inteiro por `{ whatsappId }`, então uma rota
 * `/api/charges/:id` perderia o `:id` antes de chegar aqui. É por isso que
 * todo parâmetro vem de `req.query` ou do corpo — a mesma armadilha já
 * documentada em `/api/products/search`.
 */

const empresaDaConexao = async (req: Request): Promise<number> => {
  const { whatsappId } = req.params as any;

  const whatsapp = await Whatsapp.findByPk(whatsappId, {
    attributes: ["id", "companyId"]
  });

  if (!whatsapp) throw new AppError("ERR_NO_WAPP_FOUND", 404);

  return whatsapp.companyId;
};

/**
 * GET /api/charges
 *
 * `?situacao=abertas|vencidas|pagas|todas&desde=&ate=&telefone=&pagina=&porPagina=`
 */
export const index = async (req: Request, res: Response): Promise<Response> => {
  const companyId = await empresaDaConexao(req);

  const { situacao, desde, ate, telefone, pagina, porPagina } = req.query as any;

  /*
   * As datas são validadas AQUI e o formato errado é ERRO, não descarte.
   *
   * `2026/08/06` é o engano mais comum de quem integra, e o `where` do
   * Sequelize simplesmente não casaria nada: o ERP receberia lista vazia
   * acreditando ter filtrado, e concluiria que a loja não tem cobrança
   * nenhuma. Mesma decisão do `periodoDoRelatorio`, onde data mal formatada
   * responde 400 com a lista de opções em vez de cair num padrão calado.
   */
  return res.json(
    await listarCobrancas({
      companyId,
      situacao,
      desde: desde ? validarData(desde, "desde") : undefined,
      ate: ate ? validarData(ate, "ate") : undefined,
      telefone,
      pagina: Number(pagina) || 1,
      porPagina: Number(porPagina) || undefined
    })
  );
};

/** GET /api/charges/history?id=123 — os disparos daquela cobrança. */
export const history = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const companyId = await empresaDaConexao(req);

  const id = Number((req.query as any).id);

  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError("Informe o id da cobrança em ?id=", 400);
  }

  return res.json(await historicoDaCobranca({ companyId, entryId: id }));
};

/**
 * POST /api/charges
 *
 * O ERP registra uma conta a receber. É o que faz existir o que consultar
 * depois — e o que dá à régua algo em que agir: medido em 2026-08-31, nenhum
 * dos 136 lançamentos da base tinha cliente vinculado, e a régua não cobra sem
 * contato.
 */
export const store = async (req: Request, res: Response): Promise<Response> => {
  const companyId = await empresaDaConexao(req);

  const {
    descricao,
    valor,
    vencimento,
    categoria,
    telefone,
    nome,
    email,
    referenciaExterna
  } = req.body || {};

  if (!telefone) {
    throw new AppError("Informe o telefone do cliente.", 400);
  }

  if (!vencimento) {
    throw new AppError("Informe o vencimento (AAAA-MM-DD).", 400);
  }

  return res
    .status(201)
    .json(
      await registrarCobranca({
        companyId,
        descricao,
        valor,
        vencimento,
        categoria,
        telefone,
        nome,
        email,
        referenciaExterna
      })
    );
};

/**
 * POST /api/charges/settle — o ERP dá baixa.
 *
 * É esta rota que impede a régua de cobrar quem já pagou. Sem ela a integração
 * seria de mão única, e o cliente da loja receberia cobrança de uma conta
 * quitada no caixa — a falha mais cara deste módulo, e a única que ele percebe
 * na hora.
 */
export const settle = async (req: Request, res: Response): Promise<Response> => {
  const companyId = await empresaDaConexao(req);

  const { id, pagoEm, formaDePagamento } = req.body || {};

  const entryId = Number(id);

  if (!Number.isInteger(entryId) || entryId <= 0) {
    throw new AppError("Informe o id da cobrança.", 400);
  }

  return res.json(
    await darBaixa({ companyId, entryId, pagoEm, formaDePagamento })
  );
};
