import { Request, Response } from "express";

import AppError from "../errors/AppError";
import Call from "../models/Call";
import VoipIntegration from "../models/VoipIntegration";
import * as VoipIntegrationService from "../services/VoipServices/VoipIntegrationService";
import LigarService, { MotivoDaLigacao } from "../services/VoipServices/LigarService";
import ReceberStatusDaLigacaoService, {
  buscarGravacao
} from "../services/VoipServices/ReceberStatusDaLigacaoService";
import { credencialDe } from "../services/VoipServices/VoipIntegrationService";
import { provedor } from "../services/VoipServices/provedorDeVoz";
import { duracaoLegivel } from "../helpers/ligacaoPeloCrm";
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
  return res.json(await VoipIntegrationService.mostrar(req.user.companyId));
};

export const salvar = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const { provider, clientId, clientSecret, record, active, deviceId, serverUrl, dialMode } =
    req.body;
  return res.json(
    await VoipIntegrationService.salvar({
      companyId: req.user.companyId,
      provider,
      clientId,
      clientSecret,
      deviceId,
      serverUrl,
      dialMode,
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
    "Conecte a conta de telefonia em Configurações › Opções › TELEFONIA antes de ligar.",
  desligada: "As ligações pelo CRM estão desligadas nas configurações.",
  provedor_indisponivel: "O provedor de telefonia configurado ainda não está disponível.",
  credencial_ilegivel:
    "A credencial de telefonia guardada não pôde ser lida. Peça ao administrador para informá-la de novo.",
  sem_celular:
    "Seu usuário não tem ramal nem celular para ligações. Peça ao administrador para preencher em Usuários.",
  sem_contato: "Este atendimento não tem contato para ligar.",
  grupo: "Isto é um grupo — não há um número para ligar.",
  numero_invalido:
    "O contato não tem um telefone discável. Contato do Instagram, por exemplo, não tem número.",
  em_andamento: "Você já está ligando para este cliente — atenda o seu ramal ou celular.",
  recusado_pelo_provedor: "O provedor de telefonia recusou a ligação"
};

/**
 * Liga para o cliente do atendimento. **Qualquer atendente pode** — quem está
 * com o lead é quem liga; o que limita é ter celular cadastrado.
 */
export const ligar = async (req: Request, res: Response): Promise<Response> => {
  const r = await LigarService({
    companyId: req.user.companyId,
    ticketId: req.params.ticketId,
    userId: Number(req.user.id)
  });

  if (r.ok) return res.json(r);

  const frase = FRASE[r.motivo as MotivoDaLigacao] || "Não foi possível ligar.";
  return res.status(400).json({
    ...r,
    erro:
      r.motivo === "recusado_pelo_provedor" && r.detalhe ? `${frase}: ${r.detalhe}` : frase
  });
};

/**
 * A ligação, para o marcador da conversa. O link da gravação só sai aqui,
 * conferido contra a empresa: ele abre o áudio de uma conversa com o cliente
 * para qualquer um que o tenha.
 */
export const mostrarLigacao = async (req: Request, res: Response): Promise<Response> => {
  const ligacao = await Call.findOne({
    where: { id: req.params.callId, companyId: req.user.companyId }
  });
  if (!ligacao) throw new AppError("Ligação não encontrada.", 404);

  // O áudio aparece depois do registro: sem referência ainda, e a ligação
  // atendida, procura de novo na hora.
  if (!ligacao.recordingUrl && ligacao.status === "encerrada") {
    await buscarGravacao(ligacao);
  }

  return res.json({
    id: ligacao.id,
    status: ligacao.status,
    durationSec: ligacao.durationSec,
    duracao: duracaoLegivel(ligacao.durationSec),
    // A referência não sai: quem ouve pede pela rota abaixo, que confere a
    // empresa e busca o áudio no provedor com a chave da loja.
    temGravacao: Boolean(ligacao.recordingUrl),
    failureReason: ligacao.failureReason,
    createdAt: ligacao.createdAt
  });
};

/**
 * O áudio da gravação, repassado do provedor ao navegador.
 *
 * Na Digital Vox o áudio só abre com a chave da API — não existe link
 * público. O CRM busca e repassa na hora, sem gravar no disco (decisão de
 * 2026-09-29: nada de gravação no disco, que é o teto da VPS). Referência que
 * já é URL (provedor com link público) é devolvida para o navegador abrir.
 */
export const ouvirGravacao = async (req: Request, res: Response): Promise<any> => {
  const ligacao = await Call.findOne({
    where: { id: req.params.callId, companyId: req.user.companyId }
  });
  if (!ligacao?.recordingUrl) throw new AppError("Esta ligação não tem gravação.", 404);

  if (/^https?:\/\//i.test(ligacao.recordingUrl)) {
    return res.json({ url: ligacao.recordingUrl });
  }

  const [nome, ...resto] = ligacao.recordingUrl.split(":");
  const ref = resto.join(":");
  const integracao = await VoipIntegration.findOne({
    where: { companyId: req.user.companyId }
  });
  const p = provedor(nome);
  const cred = integracao ? credencialDe(integracao) : null;
  if (!p?.baixarGravacao || !cred) {
    throw new AppError("A gravação não pode ser buscada agora: confira a conta de telefonia.", 400);
  }

  try {
    const { stream, contentType } = await p.baixarGravacao(cred, ref);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "private, no-store");
    stream.pipe(res);
  } catch (err: any) {
    throw new AppError(`Não foi possível buscar a gravação: ${err?.message || err}`, 502);
  }
};

/**
 * O aviso de status do provedor — PÚBLICO.
 *
 * Quem é a empresa é o TOKEN da URL, nunca o corpo. O provedor do caminho
 * tem de ser o da conta, e é ele quem traduz o corpo (`interpretarAviso`).
 * 200 no que foi tratado (ou não há o que fazer), 404 no token desconhecido —
 * é o jeito de um endereço errado aparecer para quem configurou —, 500 no
 * erro nosso, para o provedor tentar de novo.
 */
export const aviso = async (req: Request, res: Response): Promise<Response> => {
  const { provider, token } = req.params;
  const integracao = await VoipIntegration.findOne({
    where: { webhookToken: String(token || ""), provider: String(provider || "") }
  });
  const p = provedor(integracao?.provider);

  // Provedor que não avisa por webhook (Digital Vox) não tem o que receber.
  if (!integracao || !p?.interpretarAviso) {
    logger.warn(`[voip:${provider}] aviso com token desconhecido (${String(token).slice(0, 8)}…)`);
    return res.status(404).json({ ok: false });
  }

  try {
    const traduzido = p.interpretarAviso(req.body);
    if (!traduzido) return res.status(200).json({ ok: true, tratado: false });

    const r = await ReceberStatusDaLigacaoService({
      companyId: integracao.companyId,
      aviso: traduzido
    });
    return res.status(200).json({ ok: true, ...r });
  } catch (err: any) {
    logger.error(
      `[voip:${provider}] falha ao tratar o aviso da empresa ${integracao.companyId}: ${err?.message || err}`
    );
    return res.status(500).json({ ok: false });
  }
};
