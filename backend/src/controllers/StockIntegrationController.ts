import { Request, Response } from "express";

import AppError from "../errors/AppError";
import Product from "../models/Product";
import ConsultarOutrasUnidadesService from "../services/StockServices/ConsultarOutrasUnidadesService";
import ImportarPlanilhaDeEstoqueService from "../services/StockServices/ImportarPlanilhaDeEstoqueService";
import { testarConexao } from "../services/StockServices/minhaLojaConectadaApi";
import { camposReconhecidos } from "../services/StockServices/produtoExterno";
import SincronizarComMlcService from "../services/StockServices/SincronizarComMlcService";
import {
  buscarIntegracao,
  mostrarIntegracao,
  removerIntegracao,
  salvarIntegracao
} from "../services/StockServices/StockIntegrationService";

/*
 * Alimentar o estoque de fora é estrutural: muda o saldo do catálogo inteiro
 * da empresa de uma vez. Segue a mesma régua de desativar produto e excluir
 * O.S. — **só admin**, verificado aqui e não só escondido na tela.
 */
const exigirAdmin = (req: Request): void => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

const ehVerdadeiro = (valor: any): boolean =>
  valor === true || valor === "true" || valor === "1" || valor === 1;

export const show = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await mostrarIntegracao(req.user.companyId));
};

export const save = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  const { baseUrl, token, active, updatePrices, createMissing } = req.body;

  const integracao = await salvarIntegracao({
    companyId: req.user.companyId,
    baseUrl,
    token,
    active,
    updatePrices,
    createMissing
  });

  return res.json(integracao);
};

export const remove = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  await removerIntegracao(req.user.companyId);
  return res.json({ ok: true });
};

/**
 * Testa a conexão e mostra o QUE FOI RECONHECIDO num produto de verdade.
 *
 * A doc publicada da API não tem exemplo de resposta, então esta rota é o que
 * revela como os campos se chamam nesta instalação: ela devolve o registro
 * cru e o mapa de campos reconhecidos. Sem isso, "sincronizou e o saldo ficou
 * zero" não teria como ser diagnosticado sem abrir log de container.
 *
 * O token do corpo tem prioridade sobre o guardado: é o que permite testar
 * uma credencial ANTES de salvá-la.
 */
export const test = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  const guardada = await buscarIntegracao(req.user.companyId);
  const baseUrl = req.body.baseUrl || guardada?.baseUrl;
  const token = req.body.token || guardada?.token;

  if (!baseUrl) throw new AppError("Informe o endereço do sistema.");

  const { versao, amostra, total } = await testarConexao(baseUrl, token);

  return res.json({
    ok: true,
    versao,
    total,
    amostra,
    reconhecido: amostra ? camposReconhecidos(amostra) : null
  });
};

export const sync = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  const resumo = await SincronizarComMlcService({
    companyId: req.user.companyId,
    userId: req.user.id ? Number(req.user.id) : null,
    simular: ehVerdadeiro(req.body?.simular)
  });

  return res.json(resumo);
};

export const importSpreadsheet = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  const arquivos = req.files as Express.Multer.File[];
  const file = arquivos?.[0];

  if (!file) throw new AppError("Nenhum arquivo enviado.");

  /*
   * Os campos vêm de um `multipart/form-data`, onde TUDO é string: um
   * `updatePrices: false` chegaria como `"false"`, que é verdadeiro em
   * JavaScript. Daí o `ehVerdadeiro` em vez de `Boolean()`.
   */
  const resumo = await ImportarPlanilhaDeEstoqueService({
    companyId: req.user.companyId,
    file,
    userId: req.user.id ? Number(req.user.id) : null,
    atualizarPrecos: ehVerdadeiro(req.body?.atualizarPrecos),
    criarNovos: ehVerdadeiro(req.body?.criarNovos),
    simular: ehVerdadeiro(req.body?.simular)
  });

  return res.json(resumo);
};

/**
 * "Tem em outra unidade?" para UM produto, na hora.
 *
 * Não é admin-only, diferente do resto deste controller: quem atende no balcão
 * precisa responder isso, e a consulta não muda nada estrutural — ela lê o
 * sistema do cliente e, de carona, corrige o saldo local pelo caminho de
 * sempre (`MoveStockService`).
 */
export const otherUnits = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  const product = await Product.findOne({
    where: { id: req.params.id, companyId }
  });

  if (!product) throw new AppError("ERR_NO_PRODUCT_FOUND", 404);

  const resultado = await ConsultarOutrasUnidadesService({
    companyId,
    product,
    userId: req.user.id ? Number(req.user.id) : null,
    // O clique é um pedido explícito de dado novo: quem aperta o botão está
    // dizendo que não confia no número que está vendo.
    forcar: true
  });

  return res.json(resultado);
};
