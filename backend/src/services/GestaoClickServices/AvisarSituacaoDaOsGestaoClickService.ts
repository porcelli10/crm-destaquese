import * as Sentry from "@sentry/node";
import { Op } from "sequelize";
import Contact from "../../models/Contact";
import GestaoClickIntegration from "../../models/GestaoClickIntegration";
import FindContactByNumber from "../../helpers/FindContactByNumber";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { canalTemJanela, janelaAberta } from "../../helpers/janelaDeConversa";
import { linkDaOs } from "../../helpers/gestaoClick";
import {
  AvisoDeSituacao,
  avisosValidos,
  celularParaContato,
  chaveSemeada,
  chaveVista,
  decisaoDoAtraso,
  mexidaHaPouco,
  renderizarAviso,
  variaveisDaOs
} from "../../helpers/avisoDeSituacaoGestaoClick";
import { get as lerCache, set as gravarCache } from "../../libs/cache";
import { logger } from "../../utils/logger";
import { chamarGestaoClick } from "./gestaoClickClient";
import { resolverConexao } from "../FinancialServices/EnviarCobrancaService";
import { ultimaEntradaDoTicket } from "../MessageServices/UltimaEntradaDoTicketService";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../TicketServices/FindOrCreateTicketService";
import ShowTicketService from "../TicketServices/ShowTicketService";
import EtiquetarAtendimentoService from "../TagServices/EtiquetarAtendimentoService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import EnviarTemplatePeloCanal, {
  CANAIS_COM_TEMPLATE
} from "../TemplateServices/EnviarTemplatePeloCanal";

/** Quanto tempo o Redis lembra que uma O.S. já foi vista naquela situação. */
const LEMBRAR_S = 90 * 24 * 60 * 60;
/** Páginas de 100 por situação a cada rodada (a Rei do Celular tem ~60 em "Aparelho Pronto"). */
const MAX_PAGINAS = 5;
/** Teto de mensagens por empresa por rodada — uma config errada não vira rajada. */
const MAX_AVISOS_POR_RODADA = 20;

/** As O.S. que estão HOJE nesta situação (todas as páginas, até o teto). */
const osNaSituacao = async (
  integracao: GestaoClickIntegration,
  situacaoId: string
): Promise<any[]> => {
  const todas: any[] = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina += 1) {
    // eslint-disable-next-line no-await-in-loop
    const r = await chamarGestaoClick(integracao, "get", "ordens_servicos", {
      params: { situacao_id: situacaoId, limite: 100, pagina, ordenacao: "id", direcao: "desc" }
    });
    const lista = (r?.data || []).filter(
      (o: any) => String(o?.situacao_id) === String(situacaoId)
    );
    todas.push(...lista);
    if (!r?.meta?.proxima_pagina) break;
  }
  return todas;
};

/**
 * O contato do CRM dono da O.S.: primeiro pelo vínculo já gravado
 * (`Contacts.gestaoClickClienteId`, sem ir à API), depois pelo celular do
 * cadastro de lá. Não CRIA contato — mesma regra do aviso da O.S. do CRM: quem
 * nunca escreveu não tem janela, e criar cadastro por causa de uma troca de
 * situação é um efeito que ninguém pediu.
 */
const contatoDaOs = async (
  integracao: GestaoClickIntegration,
  companyId: number,
  os: any,
  criarContato = false
): Promise<Contact | null> => {
  const clienteId = String(os?.cliente_id ?? "").trim();
  if (!clienteId) return null;

  const vinculado = await Contact.findOne({
    where: { companyId, gestaoClickClienteId: clienteId, isGroup: { [Op.not]: true } },
    order: [["updatedAt", "DESC"]]
  });
  if (vinculado) return vinculado;

  const r = await chamarGestaoClick(integracao, "get", `clientes/${encodeURIComponent(clienteId)}`);
  const c = r?.data || {};
  for (const tel of [c.celular, c.telefone]) {
    const d = String(tel ?? "").replace(/\D/g, "");
    if (d.length < 10) continue;
    // eslint-disable-next-line no-await-in-loop
    const achado = await FindContactByNumber(d.length <= 11 ? `55${d}` : d, companyId).catch(
      () => null
    );
    if (achado) {
      await achado.update({ gestaoClickClienteId: clienteId }).catch(() => undefined);
      return achado;
    }
  }

  // Pós-venda de balcão: só com a opção ligada no aviso, e só com celular.
  if (!criarContato) return null;
  const numero = celularParaContato(c.celular) || celularParaContato(c.telefone);
  if (!numero) return null;
  const nome = String(c.nome ?? "").trim() || numero;
  const criado = await CreateOrUpdateContactService({
    name: nome,
    number: numero,
    isGroup: false,
    companyId
  });
  await criado.update({ gestaoClickClienteId: clienteId }).catch(() => undefined);
  logger.info(
    `[gestaoclick-aviso] empresa ${companyId}: contato ${criado.id} criado para o cliente ${clienteId} do GestãoClick (pós-venda de balcão)`
  );
  return criado;
};

type Resultado = "enviado" | "template" | "sem_contato" | "janela_fechada" | "falhou";

/** Aviso com `tag` ("Pós Venda"): etiqueta o atendimento depois que a mensagem SAIU. Nunca lança. */
const etiquetar = async (ticketId: number, companyId: number, aviso: AvisoDeSituacao): Promise<void> => {
  if (!aviso.tag) return;
  await EtiquetarAtendimentoService({ ticketId, companyId, nome: aviso.tag });
};

const avisarUma = async (
  integracao: GestaoClickIntegration,
  companyId: number,
  aviso: AvisoDeSituacao,
  os: any
): Promise<Resultado> => {
  const contato = await contatoDaOs(integracao, companyId, os, aviso.criarContato === true);
  if (!contato) return "sem_contato";

  const vars = variaveisDaOs(os, linkDaOs(os?.hash));
  const texto = renderizarAviso(aviso.mensagem, vars);
  if (!texto) return "falhou";

  const whatsapp = await resolverConexao(companyId, contato.id);

  /*
   * O atendimento REABRE em `pending` (fila FixIA), como na cobrança: o cliente
   * vai responder ("o motoboy pode trazer?") e é o agente de IA quem pega. Uma
   * conversa fechada perderia essa resposta.
   */
  const base = await FindOrCreateTicketService(contato, whatsapp.id, 0, companyId);
  const ticket = await ShowTicketService(base.id, companyId);

  const canal = ticket.whatsapp?.channel;
  const aberta =
    !canalTemJanela(canal) || janelaAberta(await ultimaEntradaDoTicket(ticket.id, companyId));

  // `AUTOR_SISTEMA` é o que faz o agente de IA gravar o aviso no histórico SEM
  // se pausar (origin "system"); sem ele, o agente acharia que um atendente assumiu.
  if (aberta) {
    await SendWhatsAppMessage({ body: texto, ticket, autor: AUTOR_SISTEMA });
    await etiquetar(ticket.id, companyId, aviso);
    return "enviado";
  }

  if (!aviso.template || !CANAIS_COM_TEMPLATE.includes(canal)) return "janela_fechada";

  const valores = (aviso.template.variaveis || []).map(v => vars[v] || "-");
  await EnviarTemplatePeloCanal({
    ticket,
    templateName: aviso.template.nome,
    languageCode: aviso.template.idioma || "pt_BR",
    components: valores.length
      ? [{ type: "body", parameters: valores.map(t => ({ type: "text", text: t })) }]
      : undefined,
    autor: AUTOR_SISTEMA
  });
  await etiquetar(ticket.id, companyId, aviso);
  return "template";
};

/** Uma situação de uma empresa: semeia na 1ª vez, depois avisa só as que entraram. */
const rodarAviso = async (
  integracao: GestaoClickIntegration,
  aviso: AvisoDeSituacao,
  orcamento: { restante: number }
): Promise<void> => {
  const { companyId } = integracao;
  const lista = await osNaSituacao(integracao, aviso.situacaoId);

  /*
   * SEMEADURA. Na primeira rodada de uma situação, tudo o que já está nela é
   * marcado como visto e NINGUÉM recebe mensagem: são as O.S. paradas em
   * "Aparelho Pronto" há semanas (61 na Rei do Celular em 03/11), e avisar
   * todas de uma vez seria a rajada que ninguém pediu.
   */
  const semeada = await lerCache(chaveSemeada(companyId, aviso.situacaoId)).catch(() => null);
  if (!semeada) {
    for (const os of lista) {
      // eslint-disable-next-line no-await-in-loop
      await gravarCache(chaveVista(companyId, aviso.situacaoId, String(os.id)), "semeada", "EX", LEMBRAR_S);
    }
    await gravarCache(chaveSemeada(companyId, aviso.situacaoId), String(Date.now()));
    logger.info(
      `[gestaoclick-aviso] empresa ${companyId}: situação ${aviso.situacaoId} semeada com ${lista.length} O.S. (sem aviso)`
    );
    return;
  }

  const atrasoMs = (aviso.atrasoHoras || 0) * 60 * 60 * 1000;

  const enviar = async (os: any, sufixoLog: string): Promise<void> => {
    orcamento.restante -= 1;
    try {
      const r = await avisarUma(integracao, companyId, aviso, os);
      logger.info(
        `[gestaoclick-aviso] empresa ${companyId}: O.S. ${os.codigo} "${os.nome_situacao}"${sufixoLog} → ${r}`
      );
    } catch (err: any) {
      Sentry.captureException(err);
      logger.warn(
        `[gestaoclick-aviso] empresa ${companyId}: O.S. ${os.codigo} falhou ao avisar: ${err?.message}`
      );
    }
  };

  for (const os of lista) {
    if (orcamento.restante <= 0) return;
    const chave = chaveVista(companyId, aviso.situacaoId, String(os.id));
    // eslint-disable-next-line no-await-in-loop
    if (await lerCache(chave).catch(() => "erro")) continue;

    /*
     * Marca ANTES de enviar: falhar é melhor que repetir. Um envio que estoura
     * no meio e é tentado de novo 5 min depois seria o cliente recebendo a
     * mensagem duas, três vezes. No pós-venda, a O.S. em "aguardar" é a única
     * que fica SEM marcar — pra ser reavaliada até dar a hora.
     */
    if (atrasoMs > 0) {
      const d = decisaoDoAtraso(os?.modificado_em, atrasoMs);
      if (d === "aguardar") continue;
      // eslint-disable-next-line no-await-in-loop
      await gravarCache(chave, "vista", "EX", LEMBRAR_S);
      // "tarde"/"sem_data" resolvem a O.S. sem mandar pós-venda atrasado.
      // eslint-disable-next-line no-await-in-loop
      if (d === "enviar") await enviar(os, ` (pós-venda +${aviso.atrasoHoras}h)`);
      continue;
    }

    // AVISO IMEDIATO (comportamento original): marca já e manda se mexida há pouco.
    // eslint-disable-next-line no-await-in-loop
    await gravarCache(chave, "vista", "EX", LEMBRAR_S);
    if (!mexidaHaPouco(os)) continue;
    // eslint-disable-next-line no-await-in-loop
    await enviar(os, "");
  }
};

/**
 * A rodada: toda empresa com GestãoClick ativo e pelo menos um aviso ligado.
 * NUNCA lança — o Bull re-tentaria o job, e re-tentar aqui é mandar mensagem.
 */
const AvisarSituacaoDaOsGestaoClickService = async (): Promise<void> => {
  const integracoes = await GestaoClickIntegration.findAll({ where: { active: true } });

  for (const integracao of integracoes) {
    const avisos = avisosValidos(integracao.osRegras);
    if (!avisos.length) continue;

    const orcamento = { restante: MAX_AVISOS_POR_RODADA };
    for (const aviso of avisos) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await rodarAviso(integracao, aviso, orcamento);
      } catch (err: any) {
        logger.warn(
          `[gestaoclick-aviso] empresa ${integracao.companyId}: situação ${aviso.situacaoId}: ${err?.message}`
        );
        // eslint-disable-next-line no-await-in-loop
        await GestaoClickIntegration.update(
          { lastError: err?.message, lastCheckedAt: new Date() } as any,
          { where: { companyId: integracao.companyId } }
        ).catch(() => undefined);
      }
    }
  }
};

export default AvisarSituacaoDaOsGestaoClickService;
