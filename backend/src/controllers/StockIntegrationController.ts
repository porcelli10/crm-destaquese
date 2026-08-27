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
import ReceberEstoqueDoPedrinhoService from "../services/StockServices/ReceberEstoqueDoPedrinhoService";
import SincronizarComMlcService from "../services/StockServices/SincronizarComMlcService";
import SincronizarComNexService from "../services/StockServices/SincronizarComNexService";
import {
  buscarIntegracao,
  mostrarIntegracao,
  mostrarNex,
  mostrarPedrinho,
  removerIntegracao,
  removerNex,
  removerPedrinho,
  salvarIntegracao,
  salvarNex,
  salvarPedrinho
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
 * PEDRINHO — a origem que EMPURRA
 *
 * As três primeiras são da TELA (sessão do painel, só admin): elas emitem e
 * revogam o token. A quarta é a porta de fora, e a única deste arquivo que não
 * passa por `isAuth` — quem chama lá é uma automação, não uma pessoa logada.
 * ---------------------------------------------------------------------- */

/**
 * `undefined` continua `undefined`, e é isso que importa aqui.
 *
 * O `ehVerdadeiro` acima existe para `multipart/form-data`, onde tudo chega
 * como string e o campo ausente e o `"false"` precisam virar `false`. Neste
 * corpo JSON o campo ausente significa "não mexe no que está salvo" — usar o
 * outro helper apagaria a configuração da tela a cada envio que não repetisse
 * todas as chaves.
 */
const booleanoOuIndefinido = (valor: any): boolean | undefined =>
  valor === undefined || valor === null ? undefined : Boolean(valor);

export const showPedrinho = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await mostrarPedrinho(req.user.companyId));
};

/**
 * Cria a integração (emitindo o token) ou atualiza as chaves dela.
 *
 * `rotacionarToken` é o botão "gerar outro token": o anterior para de valer na
 * mesma gravação, e todo envio que ainda o use passa a receber 401. É a única
 * forma de revogar uma credencial que vazou sem desligar a integração inteira.
 */
export const savePedrinho = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  const integracao = await salvarPedrinho({
    companyId: req.user.companyId,
    active: booleanoOuIndefinido(req.body?.active),
    updatePrices: booleanoOuIndefinido(req.body?.updatePrices),
    createMissing: booleanoOuIndefinido(req.body?.createMissing),
    rotacionarToken: ehVerdadeiro(req.body?.rotacionarToken)
  });

  return res.json(integracao);
};

export const removePedrinho = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  await removerPedrinho(req.user.companyId);
  return res.json({ ok: true });
};

/**
 * Recebe o catálogo empurrado de fora. **Sem `isAuth`** — ver o cabeçalho do
 * bloco e o `stockPushAuth`, que resolve a empresa pelo token.
 *
 * Aceita a lista em `produtos`, `products` ou `itens`, e também o corpo sendo
 * o array puro. Não é indulgência à toa: o outro lado é um script que alguém
 * vai escrever uma vez e não vai mais abrir, e recusar por causa do nome da
 * chave transformaria uma integração pronta em uma tarde de tentativa e erro.
 * O que NÃO se adivinha é o conteúdo das linhas — isso o
 * `normalizarProdutoExterno` traduz, e o que ele não reconhecer aparece no
 * resumo em vez de virar palpite.
 */
/* -------------------------------------------------------------------------
 * NEX — o CRM PUXA logando pela loja (só admin, todas)
 * ---------------------------------------------------------------------- */

export const showNex = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await mostrarNex(req.user.companyId));
};

export const saveNex = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  const { email, senha, active, updatePrices, createMissing } = req.body;

  const integracao = await salvarNex({
    companyId: req.user.companyId,
    email,
    senha,
    active: active === undefined ? undefined : ehVerdadeiro(active),
    updatePrices:
      updatePrices === undefined ? undefined : ehVerdadeiro(updatePrices),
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

export const receberDoPedrinho = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const integracao = req.stockIntegration;

  // Só acontece se alguém montar a rota sem o `stockPushAuth`. Explodir aqui é
  // melhor do que seguir com `companyId` indefinido e gravar em lugar nenhum.
  if (!integracao) {
    throw new AppError("Acesso não permitido", 401);
  }

  const corpo = req.body ?? {};
  const brutos = Array.isArray(corpo)
    ? corpo
    : corpo.produtos ?? corpo.products ?? corpo.itens;

  const simular = ehVerdadeiro(corpo.simular);

  try {
    const resumo = await ReceberEstoqueDoPedrinhoService({
      integracao,
      brutos,
      atualizarPrecos: booleanoOuIndefinido(corpo.atualizarPrecos),
      criarNovos: booleanoOuIndefinido(corpo.criarNovos),
      simular
    });

    return res.json(resumo);
  } catch (err: any) {
    /*
     * A falha é gravada ANTES de subir, como na sincronização com o Minha Loja
     * Conectada. Sem isto, um envio que falha todo dia às 3h não deixaria
     * rastro nenhum na tela: o erro voltaria para um script que ninguém lê, e
     * a integração continuaria parecendo saudável com o saldo parado.
     *
     * A simulação não escreve — ela existe justamente para não deixar marca.
     */
    if (!simular) {
      await integracao
        .update({ lastError: err?.message || String(err) })
        .catch(() => {
          // Não trocar o erro real do envio por um erro de gravação de log.
        });
    }

    throw err;
  }
};
