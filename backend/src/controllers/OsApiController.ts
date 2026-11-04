import { Request, Response } from "express";
import AppError from "../errors/AppError";
import Setting from "../models/Setting";
import Whatsapp from "../models/Whatsapp";
import ConsultarOsDoCrmService from "../services/ServiceOrderServices/ConsultarOsDoCrmService";
import BuscarOsService from "../services/MaposServices/BuscarOsService";
import ConsultarOsGestaoClickService from "../services/GestaoClickServices/ConsultarOsGestaoClickService";
import PrecoDoReparoGestaoClickService from "../services/GestaoClickServices/PrecoDoReparoGestaoClickService";
import {
  abrirOsNoGestaoClick,
  garantirClienteNoGestaoClick
} from "../services/GestaoClickServices/AbrirOsGestaoClickService";
import AbrirOsNativaService from "../services/ServiceOrderServices/AbrirOsNativaService";
import { criarOsPeloAgenteLigado } from "../services/ServiceOrderServices/criarOsPeloAgente";
import {
  CHAVE_DA_FONTE,
  ehFonteValida,
  fonteDaConsultaDeOs
} from "../services/ServiceOrderServices/fonteDaConsultaDeOs";

/**
 * As frases que o agente repete ao cliente, pelos dois caminhos. As do
 * InforOS são as mesmas do `MaposController` — a rota antiga continua com as
 * dela, intocada; esta só precisa dizer a mesma coisa quando despacha para lá.
 */
const MENSAGENS: Record<string, string> = {
  nao_encontrada:
    "Não encontrei essa O.S. no cadastro deste telefone. Confira o número.",
  sem_os_no_telefone:
    "Não encontrei nenhuma ordem de serviço registrada neste telefone.",
  sem_integracao: "Esta loja ainda não conectou o InforOS.",
  desligada: "A consulta de O.S. está desligada para esta loja.",
  erro_no_inforos:
    "Não consegui consultar o sistema da loja agora. Tente de novo em alguns minutos.",
  erro_no_gestaoclick:
    "Não consegui consultar o sistema da loja agora. Tente de novo em alguns minutos."
};

/** "sem_integracao" diz o NOME do sistema que a loja escolheu. */
const mensagemDe = (motivo: string, fonte: string): string =>
  motivo === "sem_integracao" && fonte === "gestaoclick"
    ? "Esta loja ainda não conectou o GestãoClick."
    : MENSAGENS[motivo] || "Não consegui consultar a O.S.";

/**
 * GET /api/os?telefone=5531...[&numero=12]
 *
 * A consulta do agente às O.S. — a rota ÚNICA que ele precisa conhecer. Onde
 * ela procura é a escolha da EMPRESA (`fonteDaConsultaDeOs`): as O.S. criadas
 * no CRM ou o InforOS da loja. A RaphaTech, única com InforOS, fica no
 * InforOS por padrão; as outras caem no CRM. `GET /api/service-orders` (a
 * rota antiga, direto no InforOS) continua existindo e intocada — decisão do
 * Fabio em 2026-09-18.
 *
 * O CONTRATO da resposta é o mesmo nos dois caminhos (`ok`/`os`/`lista`/
 * `total`/`motivo`/`mensagem`), para o agente não precisar de um segundo
 * vocabulário.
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
  const { numero, telefone, cpf } = req.query as {
    numero?: string;
    telefone?: string;
    cpf?: string;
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

  const { fonte } = await fonteDaConsultaDeOs(conexao.companyId);

  const r: any =
    fonte === "inforos"
      ? await BuscarOsService({ companyId: conexao.companyId, numero, telefone })
      : fonte === "gestaoclick"
      ? await ConsultarOsGestaoClickService({
          companyId: conexao.companyId,
          numero,
          telefone,
          cpf
        })
      : await ConsultarOsDoCrmService({
          companyId: conexao.companyId,
          numero,
          telefone
        });

  if (r.ok) {
    return res.json(
      r.os
        ? { ok: true, fonte, os: r.os }
        : { ok: true, fonte, lista: r.lista, total: r.total }
    );
  }

  // "nao_encontrada" cobre a O.S. que não existe E a que é de outra pessoa,
  // de propósito — ver os serviços.
  return res.json({
    ok: false,
    fonte,
    motivo: r.motivo,
    mensagem: mensagemDe(r.motivo || "", fonte)
  });
};

/**
 * POST /api/os — o agente ABRE a O.S. no GestãoClick (2026-10-20).
 *
 * Corpo: `{ telefone, nome?, equipamento?, marca?, modelo?, defeito,
 * condicoes?, acessorios?, observacoes? }`. O telefone é o da CONVERSA (o
 * agente o tira do contexto do turno, não do modelo). Responde sempre 200 com
 * `{ ok, ... }` — a frase de recusa vai pronta para o agente repetir.
 */
export const abrirViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const conexao = await Whatsapp.findByPk(whatsappId);
  const b = req.body || {};
  if (!b.telefone) {
    return res.status(400).json({ ok: false, motivo: "telefone_obrigatorio", mensagem: "Informe o telefone da conversa." });
  }
  return res.json(
    await abrirOsNoGestaoClick({
      companyId: conexao.companyId,
      telefone: String(b.telefone),
      nome: b.nome,
      equipamento: b.equipamento,
      marca: b.marca,
      modelo: b.modelo,
      defeito: b.defeito,
      condicoes: b.condicoes,
      acessorios: b.acessorios,
      observacoes: b.observacoes,
      tipo: b.tipo,
      cpf: b.cpf,
      nascimento: b.nascimento,
      email: b.email,
      endereco: b.endereco && typeof b.endereco === "object" ? b.endereco : undefined,
      itens: Array.isArray(b.itens) ? b.itens : undefined,
      delivery: b.delivery
    })
  );
};

/**
 * POST /api/os/crm — o agente ABRE a O.S. NATIVA do CRM (tabela ServiceOrders).
 *
 * Irmã da `abrirViaApi` (que abre no GestãoClick): mesma forma de resposta
 * (`{ ok, ... }` sempre 200, com a frase pronta para o agente repetir), mas
 * cria no CRM. Só vale com a flag `criarOsPeloAgente` ligada na empresa —
 * criar O.S. deixa registro visível ao time, então nasce desligado.
 *
 * `tokenAuth` entrega `whatsappId` em `req.params`; a empresa sai dele, nunca
 * do corpo. O telefone é o da CONVERSA (o agente o tira do contexto do turno).
 */
export const abrirNativaViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const conexao = await Whatsapp.findByPk(whatsappId);
  if (!conexao) throw new AppError("ERR_NO_WAPP_FOUND", 404);

  const b = req.body || {};
  if (!b.telefone) {
    return res.status(400).json({ ok: false, motivo: "telefone_obrigatorio", mensagem: "Informe o telefone da conversa." });
  }
  if (!(await criarOsPeloAgenteLigado(conexao.companyId))) {
    return res.json({ ok: false, motivo: "desligado", mensagem: "Abrir O.S. pelo agente está desligado nesta loja." });
  }

  return res.json(
    await AbrirOsNativaService({
      companyId: conexao.companyId,
      telefone: String(b.telefone),
      nome: b.nome,
      equipamento: b.equipamento,
      marca: b.marca,
      modelo: b.modelo,
      defeito: b.defeito,
      valor: b.valor
    })
  );
};

/** GET /api/os/preco?modelo=M12&peca=tela — preço de tela/bateria no GestãoClick. */
export const precoViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const conexao = await Whatsapp.findByPk(whatsappId);
  const { modelo, peca } = req.query as { modelo?: string; peca?: string };
  return res.json(await PrecoDoReparoGestaoClickService({ companyId: conexao.companyId, modelo, peca }));
};

/** POST /api/os/cliente — o agente cadastra o cliente no GestãoClick. */
export const cadastrarClienteViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const conexao = await Whatsapp.findByPk(whatsappId);
  const b = req.body || {};
  if (!b.telefone) {
    return res.status(400).json({ ok: false, motivo: "telefone_obrigatorio", mensagem: "Informe o telefone da conversa." });
  }
  return res.json(
    await garantirClienteNoGestaoClick({
      companyId: conexao.companyId,
      telefone: String(b.telefone),
      nome: b.nome,
      email: b.email,
      cpf: b.cpf
    })
  );
};

const exigirAdmin = (req: Request): void => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

/** GET /os-consulta/fonte — o que vale, o que foi escolhido e o padrão. */
export const fonte = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await fonteDaConsultaDeOs(req.user.companyId));
};

/**
 * PUT /os-consulta/fonte  { fonte: "crm" | "inforos" | "gestaoclick" | null }
 *
 * Nulo volta ao padrão (apaga a escolha). Valor fora da lista é recusado, não
 * gravado: um valor inventado cairia no padrão calado na leitura, e o admin
 * veria a tela dizer uma coisa e o agente fazer outra.
 */
export const gravarFonte = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId } = req.user;
  const { fonte: valor } = req.body as { fonte?: unknown };

  if (valor === null || valor === undefined || valor === "") {
    await Setting.destroy({ where: { companyId, key: CHAVE_DA_FONTE } });
    return res.json(await fonteDaConsultaDeOs(companyId));
  }

  if (!ehFonteValida(valor)) {
    throw new AppError("ERR_FONTE_DE_CONSULTA_INVALIDA", 400);
  }

  const [setting] = await Setting.findOrCreate({
    where: { companyId, key: CHAVE_DA_FONTE },
    defaults: { companyId, key: CHAVE_DA_FONTE, value: valor } as any
  });
  if (setting.value !== valor) await setting.update({ value: valor });

  return res.json(await fonteDaConsultaDeOs(companyId));
};
