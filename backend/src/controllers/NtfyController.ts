import RegistrarEventoDoTicketService from "../services/TicketEventServices/RegistrarEventoDoTicketService";
import { Request, Response } from "express";

import AppError from "../errors/AppError";
import * as NtfyIntegrationService from "../services/NtfyServices/NtfyIntegrationService";
import EnviarNumeroParaNtfyService, {
  MotivoDoAviso
} from "../services/NtfyServices/EnviarNumeroParaNtfyService";

const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

/**
 * A configuração é de ADMIN, inclusive para LER.
 *
 * O tópico e o token são as duas coisas que permitem publicar — e, no ntfy.sh
 * público, o tópico é também o que permite LER tudo que a loja despacha. É a
 * mesma régua que tirou a URL do webhook de automação de `GET /settings`,
 * onde qualquer atendente logado a enxergava.
 */
export const mostrar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  return res.json({
    integracao: await NtfyIntegrationService.mostrar(req.user.companyId, true),
    servidorPadrao: NtfyIntegrationService.SERVIDOR_PADRAO
  });
};

export const salvar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  const { serverUrl, topic, token, active } = req.body;

  return res.json(
    await NtfyIntegrationService.salvar({
      companyId: req.user.companyId,
      serverUrl,
      topic,
      token,
      active
    })
  );
};

export const remover = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  await NtfyIntegrationService.remover(req.user.companyId);

  return res.status(200).json({ ok: true });
};

export const testar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  return res.json(await NtfyIntegrationService.testar(req.user.companyId));
};

export const gerarTopico = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  return res.json({ topic: NtfyIntegrationService.gerarTopico() });
};

/**
 * As frases dos motivos moram AQUI, e não no serviço.
 *
 * O serviço devolve um código; quem escreve para gente é a borda. É o mesmo
 * arranjo do `motivoDaFalhaNoEnvio`: a régua não sabe português, e assim ela
 * continua testável sem depender de texto.
 */
const FRASE: Record<MotivoDoAviso, string> = {
  sem_integracao:
    "Configure o ntfy em Configurações › Opções antes de usar este botão.",
  desligada: "O aviso por ntfy está desligado nas configurações.",
  sem_contato: "Este atendimento não tem contato para ligar.",
  numero_invalido:
    "O contato não tem um telefone discável. Contato do Instagram, por exemplo, não tem número.",
  grupo: "Isto é um grupo — não há um número para ligar.",
  recusado_pelo_servidor: "O servidor ntfy recusou o aviso"
};

/**
 * Manda o número deste atendimento para o celular.
 *
 * **Qualquer atendente pode.** Quem está com o lead na frente é quem vai
 * ligar; exigir admin faria o número ser copiado à mão da tela, que é
 * exatamente o trabalho que este botão veio tirar. A mesma régua que deixa
 * qualquer atendente marcar compromisso na agenda enquanto só o admin conecta
 * a conta.
 */
export const avisar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;

  const r = await EnviarNumeroParaNtfyService({
    companyId: req.user.companyId,
    ticketId
  });

  if (r.ok) {
    /*
     * O clique vira evento da linha do tempo — é daí que o relatório de
     * vendedores tira "clicou em ligar" e "venda de ligação". Só o que deu
     * certo: um aviso que não saiu não é uma ligação pedida.
     */
    RegistrarEventoDoTicketService({
      ticketId: Number(ticketId),
      companyId: req.user.companyId,
      type: "call_requested",
      // O nome sai do join com Users na leitura; o payload fica vazio.
      userId: Number(req.user.id)
    });
    return res.json(r);
  }

  const frase = FRASE[r.motivo as MotivoDoAviso] || "Não foi possível avisar.";

  return res.status(400).json({
    ...r,
    // O detalhe do servidor entra na frase quando existe: "recusou o aviso"
    // sozinho não diz se é token, URL ou limite de uso.
    erro: r.detalhe && r.motivo === "recusado_pelo_servidor"
      ? `${frase}: ${r.detalhe}`
      : frase
  });
};
