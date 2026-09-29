import { Request, Response } from "express";

import AppError from "../errors/AppError";
import Call from "../models/Call";
import VoipIntegration from "../models/VoipIntegration";
import * as VoipIntegrationService from "../services/VoipServices/VoipIntegrationService";
import LigarService, { MotivoDaLigacao } from "../services/VoipServices/LigarService";
import ReceberStatusDaDirectcallService, {
  buscarDetalhes
} from "../services/VoipServices/ReceberStatusDaDirectcallService";
import { duracaoLegivel, ehFinal } from "../helpers/ligacaoPeloCrm";
import { logger } from "../utils/logger";

const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

/*
 * A configuração é de ADMIN, inclusive para ler: o endereço de status tem o
 * token dentro, e com ele se forja o status das ligações da empresa.
 */
export const mostrar = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json({
    integracao: await VoipIntegrationService.mostrar(req.user.companyId)
  });
};

export const salvar = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const { clientId, clientSecret, record, active } = req.body;
  return res.json(
    await VoipIntegrationService.salvar({
      companyId: req.user.companyId,
      clientId,
      clientSecret,
      record: record === undefined ? undefined : record === true || record === "true",
      active: active === undefined ? undefined : active === true || active === "true"
    })
  );
};

export const remover = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  await VoipIntegrationService.remover(req.user.companyId);
  return res.json({ ok: true });
};

export const testar = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await VoipIntegrationService.testar(req.user.companyId));
};

/** Para desenhar o botão — qualquer usuário logado, sem credencial nenhuma. */
export const situacao = async (req: Request, res: Response): Promise<Response> =>
  res.json(
    await VoipIntegrationService.situacaoParaUsuario(
      req.user.companyId,
      Number(req.user.id)
    )
  );

/*
 * As frases moram aqui, e não no serviço — o mesmo arranjo do ntfy: a régua
 * devolve um código, e quem escreve para gente é a borda.
 */
const FRASE: Record<MotivoDaLigacao, string> = {
  sem_integracao:
    "Conecte a conta da Directcall em Configurações › Opções › TELEFONIA antes de ligar.",
  desligada: "As ligações pelo CRM estão desligadas nas configurações.",
  credencial_ilegivel:
    "A credencial da Directcall guardada não pôde ser lida. Peça ao administrador para informá-la de novo.",
  sem_celular:
    "Seu usuário não tem celular para ligações. Peça ao administrador para preencher em Usuários.",
  sem_contato: "Este atendimento não tem contato para ligar.",
  grupo: "Isto é um grupo — não há um número para ligar.",
  numero_invalido:
    "O contato não tem um telefone discável. Contato do Instagram, por exemplo, não tem número.",
  em_andamento: "Você já está ligando para este cliente — atenda o seu celular.",
  recusado_pelo_provedor: "A Directcall recusou a ligação"
};

/**
 * Liga para o cliente do atendimento. **Qualquer atendente pode** — quem está
 * com o lead é quem liga; o que limita é ter celular cadastrado.
 */
export const ligar = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;

  const r = await LigarService({
    companyId: req.user.companyId,
    ticketId,
    userId: Number(req.user.id)
  });

  if (r.ok) return res.json(r);

  const frase = FRASE[r.motivo as MotivoDaLigacao] || "Não foi possível ligar.";
  return res.status(400).json({
    ...r,
    erro:
      r.motivo === "recusado_pelo_provedor" && r.detalhe
        ? `${frase}: ${r.detalhe}`
        : frase
  });
};

/**
 * A ligação, para o marcador da conversa: situação, duração e se há
 * gravação. Sem gravação ainda e a ligação já encerrada, pergunta ao extrato
 * NA HORA — o aviso de fim chega antes de a Directcall ter o áudio pronto.
 *
 * O link da gravação só sai aqui, conferido contra a empresa: ele abre o
 * áudio de uma conversa com o cliente para qualquer um que o tenha.
 */
export const mostrarLigacao = async (req: Request, res: Response): Promise<Response> => {
  const ligacao = await Call.findOne({
    where: { id: req.params.callId, companyId: req.user.companyId }
  });
  if (!ligacao) throw new AppError("Ligação não encontrada.", 404);

  if (!ligacao.recordingUrl && ehFinal(ligacao.status) && ligacao.status !== "falhou") {
    await buscarDetalhes(ligacao);
  }

  return res.json({
    id: ligacao.id,
    status: ligacao.status,
    durationSec: ligacao.durationSec,
    duracao: duracaoLegivel(ligacao.durationSec),
    recordingUrl: ligacao.recordingUrl,
    failureReason: ligacao.failureReason,
    createdAt: ligacao.createdAt
  });
};

/**
 * O aviso de status que a Directcall manda — PÚBLICO.
 *
 * Quem é a empresa é o TOKEN da URL, nunca o corpo: ler um `companyId` do
 * corpo daria a qualquer um a capacidade de escrever status nas ligações de
 * outro cliente do CRM. Mesmas respostas do webhook de SMS: 200 no que foi
 * tratado (ou não há o que fazer), 404 no token desconhecido — é o jeito de um
 * endereço errado aparecer para quem configurou —, 500 no erro nosso, para a
 * Directcall tentar de novo.
 */
export const avisoDaDirectcall = async (req: Request, res: Response): Promise<Response> => {
  const integracao = await VoipIntegration.findOne({
    where: { webhookToken: String(req.params.token || "") }
  });

  if (!integracao) {
    logger.warn(
      `[voip:directcall] aviso com token desconhecido (${String(req.params.token).slice(0, 8)}…)`
    );
    return res.status(404).json({ ok: false });
  }

  try {
    const r = await ReceberStatusDaDirectcallService({
      companyId: integracao.companyId,
      payload: req.body
    });
    if (!r.tratado) {
      // O corpo cru vai para o log, CORTADO, enquanto o formato do aviso não
      // estiver confirmado com uma conta real — é por ele que se descobre
      // qual campo carrega o identificador. Sem os números: são dados pessoais.
      const { origem, destino, ...resto } = req.body || {};
      logger.info(
        `[voip:directcall] empresa ${integracao.companyId}: aviso sem ligação conhecida: ${JSON.stringify(resto).slice(0, 500)}`
      );
    }
    return res.status(200).json({ ok: true, ...r });
  } catch (err: any) {
    logger.error(
      `[voip:directcall] falha ao tratar o aviso da empresa ${integracao.companyId}: ${err?.message || err}`
    );
    return res.status(500).json({ ok: false });
  }
};
