import { Request, Response } from "express";

import AppError from "../errors/AppError";
import { logger } from "../utils/logger";
import Product from "../models/Product";
import ConsultarOutrasUnidadesService from "../services/StockServices/ConsultarOutrasUnidadesService";
import ImportarPlanilhaDeEstoqueService from "../services/StockServices/ImportarPlanilhaDeEstoqueService";
import { testarConexao } from "../services/StockServices/minhaLojaConectadaApi";
import PreencherOutrasUnidadesService, {
  estaEmAndamento,
  progressoDasOutrasUnidades
} from "../services/StockServices/PreencherOutrasUnidadesService";
import { camposReconhecidos } from "../services/StockServices/produtoExterno";
import SincronizarComMlcService from "../services/StockServices/SincronizarComMlcService";
import SincronizarComNexService from "../services/StockServices/SincronizarComNexService";
import SincronizarComSmartposService from "../services/StockServices/SincronizarComSmartposService";
import SincronizarComGestaoClickService from "../services/StockServices/SincronizarComGestaoClickService";
import SincronizarComVirabcService from "../services/StockServices/SincronizarComVirabcService";
import {
  buscarPrazos as buscarPrazosVirabc,
  buscarPrecos as buscarPrecosVirabc,
  indexarPrazos as indexarPrazosVirabc,
  motivoDoErroVirabc,
  paraProdutoExternoVirabc
} from "../services/StockServices/virabcApi";
import { paraProdutoExternoGestaoClick } from "../services/StockServices/gestaoClickProdutos";
import {
  mostrarEstoqueGestaoClick,
  removerEstoqueGestaoClick,
  salvarEstoqueGestaoClick
} from "../services/StockServices/EstoqueGestaoClickService";
import { integracaoAtiva as integracaoGestaoClickAtiva } from "../services/GestaoClickServices/GestaoClickClienteService";
import { chamarGestaoClick } from "../services/GestaoClickServices/gestaoClickClient";
import {
  listarProdutosSmartpos,
  motivoDoErroSmartpos,
  paraProdutoExternoSmartpos
} from "../services/StockServices/smartposApi";
import { decifrar } from "../helpers/segredoDeIntegracao";
import {
  buscarIntegracao,
  mostrarIntegracao,
  mostrarNex,
  mostrarSmartpos,
  mostrarVirabc,
  PROVIDER_GESTAOCLICK,
  PROVIDER_SMARTPOS,
  PROVIDER_VIRABC,
  removerVirabc,
  salvarVirabc,
  removerIntegracao,
  removerNex,
  removerSmartpos,
  salvarIntegracao,
  salvarNex,
  salvarSmartpos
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

  const { companyId } = req.user;

  // O progresso do preenchimento vem junto: é o que a tela usa para dizer
  // "1.203 de 5.062" em vez de deixar o usuário no escuro por duas horas e meia.
  const [integracao, outrasUnidades] = await Promise.all([
    mostrarIntegracao(companyId),
    progressoDasOutrasUnidades(companyId)
  ]);

  return res.json({ ...integracao, outrasUnidades });
};

export const save = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  const { baseUrl, token, active, updatePrices, updateNames, createMissing } =
    req.body;

  const integracao = await salvarIntegracao({
    companyId: req.user.companyId,
    baseUrl,
    token,
    active,
    updatePrices,
    updateNames,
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
    atualizarNomes: ehVerdadeiro(req.body?.atualizarNomes),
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

/**
 * Começa a preencher o saldo das outras unidades de TODO o catálogo.
 *
 * Responde na hora e continua rodando ao fundo: são ~2h30 para os 5 mil
 * produtos da Tupã, no ritmo que o teto de 60 chamadas/minuto da API permite.
 * Uma requisição HTTP esperando isso morreria no timeout do Traefik muito
 * antes, e o trabalho já feito seria perdido junto.
 *
 * O progresso é lido no `GET /products/integration`, que conta quantos produtos
 * já têm data de consulta — a mesma coluna que a tela mostra.
 */
export const fillOtherUnits = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  const { companyId } = req.user;

  if (estaEmAndamento(companyId)) {
    return res.json({ iniciado: false, motivo: "ja_em_andamento" });
  }

  /*
   * Sem `await`: quem chamou recebe a resposta agora. O `catch` existe porque
   * promessa solta que rejeita derruba o processo no Node — e derrubar o
   * backend por causa de um preenchimento de estoque seria trocar um número
   * vazio na tela por uma queda geral.
   */
  PreencherOutrasUnidadesService({ companyId }).catch(err => {
    logger.error(
      `[MLC] preenchimento de outras unidades da empresa ${companyId} falhou: ${err?.message}`
    );
  });

  return res.json({ iniciado: true });
};

/* -------------------------------------------------------------------------
 * NEX — o CRM PUXA logando pela loja (só admin, todas)
 * ---------------------------------------------------------------------- */

export const showNex = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await mostrarNex(req.user.companyId));
};

export const saveNex = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  const { email, senha, active, updatePrices, updateNames, createMissing } =
    req.body;

  const integracao = await salvarNex({
    companyId: req.user.companyId,
    email,
    senha,
    active: active === undefined ? undefined : ehVerdadeiro(active),
    updatePrices:
      updatePrices === undefined ? undefined : ehVerdadeiro(updatePrices),
    updateNames:
      updateNames === undefined ? undefined : ehVerdadeiro(updateNames),
    createMissing:
      createMissing === undefined ? undefined : ehVerdadeiro(createMissing)
  });

  return res.json(integracao);
};

export const removeNex = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  await removerNex(req.user.companyId);
  return res.json({ ok: true });
};

export const syncNex = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  const resumo = await SincronizarComNexService({
    companyId: req.user.companyId,
    userId: req.user.id ? Number(req.user.id) : null,
    simular: ehVerdadeiro(req.body?.simular)
  });

  return res.json(resumo);
};

/* -------------------------------------------------------------------------
 * SMARTPOS — o CRM PUXA por API (só admin, todas)
 * ---------------------------------------------------------------------- */

const opcional = (valor: any): boolean | undefined =>
  valor === undefined ? undefined : ehVerdadeiro(valor);

export const showSmartpos = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await mostrarSmartpos(req.user.companyId));
};

export const saveSmartpos = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  const { keyId, secret, active, updatePrices, updateNames, createMissing } =
    req.body;

  const integracao = await salvarSmartpos({
    companyId: req.user.companyId,
    keyId,
    secret,
    active: opcional(active),
    updatePrices: opcional(updatePrices),
    updateNames: opcional(updateNames),
    createMissing: opcional(createMissing)
  });

  return res.json(integracao);
};

export const removeSmartpos = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  await removerSmartpos(req.user.companyId);
  return res.json({ ok: true });
};

/**
 * Testa a chave e devolve UM produto cru, mais como ele foi traduzido.
 *
 * A doc da SmartPOS não mostra quantidade em estoque; é esta rota que revela
 * se o campo existe e como se chama. A chave do corpo tem prioridade sobre a
 * guardada — é o que permite testar ANTES de salvar.
 */
export const testSmartpos = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  const guardada = await buscarIntegracao(req.user.companyId, PROVIDER_SMARTPOS);
  const keyId = String(req.body?.keyId || guardada?.apiKeyId || "").trim();
  const secret = String(
    req.body?.secret ||
      (guardada?.apiKeySecret ? decifrar(guardada.apiKeySecret) : "") ||
      ""
  ).trim();

  if (!keyId || !secret) {
    throw new AppError("Informe o Identificador e o Segredo da chave.");
  }

  let pagina;
  try {
    pagina = await listarProdutosSmartpos({ keyId, secret }, 1, 1);
  } catch (err: any) {
    throw new AppError(motivoDoErroSmartpos(err));
  }

  const amostra = pagina.itens[0] || null;

  return res.json({
    ok: true,
    total: pagina.total,
    amostra,
    traduzido: amostra ? paraProdutoExternoSmartpos(amostra) : null
  });
};

export const syncSmartpos = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  const resumo = await SincronizarComSmartposService({
    companyId: req.user.companyId,
    userId: req.user.id ? Number(req.user.id) : null,
    simular: ehVerdadeiro(req.body?.simular)
  });

  return res.json(resumo);
};

/* -------------------------------------------------------------------------
 * GESTÃOCLICK — o CRM PUXA por API; os tokens são os mesmos da O.S. (só admin)
 * ---------------------------------------------------------------------- */

export const showGestaoClick = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await mostrarEstoqueGestaoClick(req.user.companyId));
};

export const saveGestaoClick = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const b = req.body || {};
  return res.json(
    await salvarEstoqueGestaoClick({
      companyId: req.user.companyId,
      baseUrl: b.baseUrl,
      accessToken: b.accessToken,
      secretToken: b.secretToken,
      active: opcional(b.active),
      updatePrices: opcional(b.updatePrices),
      updateNames: opcional(b.updateNames),
      createMissing: opcional(b.createMissing),
      stockGroups: b.stockGroups,
      stockCodes: b.stockCodes
    })
  );
};

export const removeGestaoClick = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  await removerEstoqueGestaoClick(req.user.companyId);
  return res.json({ ok: true });
};

/**
 * Pede UM produto ao GestãoClick e devolve o cru e como ele foi traduzido,
 * com os grupos e códigos que a empresa salvou. Só leitura.
 */
export const testGestaoClick = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const gc = await integracaoGestaoClickAtiva(req.user.companyId);
  if (!gc) {
    throw new AppError("Salve as credenciais do GestãoClick antes de testar.");
  }
  const sync = await buscarIntegracao(req.user.companyId, PROVIDER_GESTAOCLICK);
  let r: any;
  try {
    r = await chamarGestaoClick(gc, "get", "produtos", { params: { limite: 1, pagina: 1 } });
  } catch (err: any) {
    throw new AppError(`O GestãoClick não respondeu: ${err?.message || err}`);
  }
  const amostra = (r?.data || [])[0] || null;
  return res.json({
    ok: true,
    total: Number(r?.meta?.total_registros) || null,
    amostra,
    traduzido: amostra
      ? paraProdutoExternoGestaoClick(amostra, sync?.stockGroups || null, sync?.stockCodes || null)
      : null
  });
};

export const syncGestaoClick = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const resumo = await SincronizarComGestaoClickService({
    companyId: req.user.companyId,
    userId: req.user.id ? Number(req.user.id) : null,
    simular: ehVerdadeiro(req.body?.simular)
  });
  return res.json(resumo);
};

/* -------------------------------------------------------------------------
 * VIRABC — tabela de preços + tabela de prazos, um token cada (só admin)
 * ---------------------------------------------------------------------- */

export const showVirabc = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await mostrarVirabc(req.user.companyId));
};

export const saveVirabc = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const b = req.body || {};
  return res.json(
    await salvarVirabc({
      companyId: req.user.companyId,
      tokenPrecos: b.tokenPrecos,
      tokenPrazos: b.tokenPrazos,
      active: opcional(b.active),
      updatePrices: opcional(b.updatePrices),
      updateNames: opcional(b.updateNames),
      createMissing: opcional(b.createMissing)
    })
  );
};

export const removeVirabc = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  await removerVirabc(req.user.companyId);
  return res.json({ ok: true });
};

/**
 * Chama as DUAS tabelas e devolve quantos itens vieram, um exemplo de cada e
 * como o exemplo de preço foi traduzido (nome, preço, prazo). Só leitura. Os
 * tokens do corpo têm prioridade sobre os guardados — é o que deixa testar
 * ANTES de salvar.
 */
export const testVirabc = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const guardada = await buscarIntegracao(req.user.companyId, PROVIDER_VIRABC);
  const tokenPrecos = String(
    req.body?.tokenPrecos || (guardada?.token ? decifrar(guardada.token) : "") || ""
  ).trim();
  const tokenPrazos = String(
    req.body?.tokenPrazos || (guardada?.apiKeySecret ? decifrar(guardada.apiKeySecret) : "") || ""
  ).trim();
  if (!tokenPrecos) throw new AppError("Informe o token da tabela de preços.");

  const credencial = { tokenPrecos, tokenPrazos: tokenPrazos || null };
  let precos: any[];
  try {
    precos = await buscarPrecosVirabc(credencial);
  } catch (err: any) {
    throw new AppError(motivoDoErroVirabc(err, "preços"));
  }
  let prazos: any[] = [];
  let erroPrazos: string | null = null;
  if (tokenPrazos) {
    try {
      prazos = await buscarPrazosVirabc(credencial);
    } catch (err: any) {
      erroPrazos = motivoDoErroVirabc(err, "prazos");
    }
  }
  const indice = indexarPrazosVirabc(prazos);
  const traduzidos = precos.map(p => paraProdutoExternoVirabc(p, indice));
  const exemplo = traduzidos.find(t => t.prazo && t.precoVenda) || traduzidos[0] || null;

  return res.json({
    ok: true,
    precos: precos.length,
    prazos: prazos.length,
    comPrazo: traduzidos.filter(t => t.prazo).length,
    semPreco: traduzidos.filter(t => t.precoVenda === null).length,
    erroPrazos,
    exemplo
  });
};

export const syncVirabc = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(
    await SincronizarComVirabcService({
      companyId: req.user.companyId,
      userId: req.user.id ? Number(req.user.id) : null,
      simular: ehVerdadeiro(req.body?.simular)
    })
  );
};
