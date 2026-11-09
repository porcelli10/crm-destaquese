import fs from "fs";
import path from "path";

import AppError from "../../errors/AppError";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { canalTemJanela, janelaAberta } from "../../helpers/janelaDeConversa";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";
import { motivoDaFalhaNoEnvio } from "../../helpers/motivoDaFalhaNoEnvio";
import { montarComponentes } from "../../helpers/variaveisDeTemplate";
import { variaveisDaNota } from "../../helpers/templateDaNota";
import { logger } from "../../utils/logger";
import FiscalSetting from "../../models/FiscalSetting";
import ServiceInvoice from "../../models/ServiceInvoice";
import ServiceOrder from "../../models/ServiceOrder";
import Whatsapp from "../../models/Whatsapp";
import { ultimaEntradaDoTicket } from "../MessageServices/UltimaEntradaDoTicketService";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMedia from "../WbotServices/SendWhatsAppMedia";
import EnviarTemplatePeloCanal, {
  CANAIS_COM_TEMPLATE
} from "../TemplateServices/EnviarTemplatePeloCanal";
import { uploadOfficialMedia } from "../WABAServices/whatsappOfficialApi";
import ResolverDestinoDaOsService, {
  abrirAtendimentoParaOs
} from "../ServiceOrderServices/ResolverDestinoDaOsService";
import { quandoOClienteEscreveu } from "../ServiceOrderServices/SendServiceOrderPdfService";
import { pdfDaNota } from "./DanfseService";
import { statusDoTemplateDaNota } from "./TemplateDaNotaService";

/*
 * Manda o PDF da NFS-e ao cliente pelo WhatsApp do atendimento da O.S.
 *
 * | situação | como sai |
 * |---|---|
 * | janela de 24h aberta (ou canal sem janela) | o PDF como mídia livre |
 * | janela fechada, template da nota configurado | o template, com o PDF no cabeçalho DOCUMENT |
 * | janela fechada, sem template | não sai — a frase manda baixar o PDF |
 *
 * A mesma mecânica do envio da O.S. (`SendServiceOrderPdfService`): o PDF vai
 * à Meta por `uploadOfficialMedia` e o template pelo `EnviarTemplatePeloCanal`.
 * Resultado é DEVOLVIDO, não lançado, quando o problema pede um próximo passo
 * da pessoa (janela, template em análise ou reprovado).
 *
 * O PDF vai para a RAIZ de `public/`: os senders gravam só o basename no
 * `mediaUrl`, e numa subpasta o download dentro do CRM quebraria.
 */

const pasta = path.resolve(__dirname, "..", "..", "..", "public");

export interface ResultadoDoEnvioDaNota {
  ok: boolean;
  via?: "midia" | "template";
  mensagem?: string;
}

export const EnviarNfseAoClienteService = async (
  notaId: number | string,
  companyId: number
): Promise<ResultadoDoEnvioDaNota> => {
  const nota = await ServiceInvoice.findOne({ where: { id: notaId, companyId } });
  if (!nota) throw new AppError("Nota não encontrada.", 404);
  if (nota.status !== "autorizada") {
    throw new AppError("Só nota autorizada é enviada ao cliente.");
  }
  if (!nota.serviceOrderId) {
    return { ok: false, mensagem: "A O.S. desta nota foi apagada; baixe o PDF e envie à mão." };
  }

  const os = await ServiceOrder.findOne({ where: { id: nota.serviceOrderId, companyId } });
  if (!os) {
    return { ok: false, mensagem: "A O.S. desta nota não foi encontrada; baixe o PDF." };
  }

  const cfg = await FiscalSetting.findOne({ where: { companyId } });
  const temTemplate = Boolean(cfg?.templateNotaNome);

  const destino = await ResolverDestinoDaOsService({ serviceOrder: os, companyId });

  // Contato sem conversa nenhuma: a janela está fechada por construção. Só vale
  // abrir um atendimento se houver template para mandar — senão seria um card
  // na fila para uma mensagem que não sai.
  if (!destino.ticketId && destino.contactId && temTemplate) {
    destino.ticketId = await abrirAtendimentoParaOs(destino.contactId, companyId);
  }
  if (!destino.ticketId) {
    return {
      ok: false,
      mensagem: "O cliente não tem conversa no WhatsApp com a loja. Baixe o PDF e envie por outro meio."
    };
  }

  const ticket = await ShowTicketService(destino.ticketId, companyId);
  const canal = ticket.whatsapp?.channel;
  const ultimaEntrada = canalTemJanela(canal)
    ? await ultimaEntradaDoTicket(ticket.id, companyId)
    : null;
  const dentroDaJanela = !canalTemJanela(canal) || janelaAberta(ultimaEntrada);
  const quando = quandoOClienteEscreveu(ultimaEntrada);

  if (!dentroDaJanela && (!temTemplate || !CANAIS_COM_TEMPLATE.includes(canal))) {
    return {
      ok: false,
      mensagem: `${quando} Fora da janela de 24h o WhatsApp só entrega arquivo por template, e o template da nota não está configurado (Configurações › Nota fiscal). Baixe o PDF, ou mande quando o cliente escrever.`
    };
  }

  const { variaveis, vazias } = variaveisDaNota(nota.tomadorNome || os.customerName, nota.numeroNfse);
  if (!dentroDaJanela && vazias.length) {
    return {
      ok: false,
      mensagem: `O template da nota precisa de ${vazias.join(" e ")}, e esta nota está sem. Baixe o PDF.`
    };
  }

  // Para o cliente vai só o DANFSe OFICIAL, gerado pelo portal. Sem ele, o
  // envio para e diz por quê — mandar o auxiliar no lugar seria entregar ao
  // cliente um documento que não é a nota.
  const { buffer, nome } = await pdfDaNota(nota.id, companyId, { exigirOficial: true });
  const arquivo = `nfse-${companyId}-${nota.id}-${Date.now()}.pdf`;
  const caminho = path.resolve(pasta, arquivo);
  fs.writeFileSync(caminho, buffer);

  if (dentroDaJanela) {
    await SendWhatsAppMedia({
      media: {
        path: caminho,
        originalname: nome,
        filename: arquivo,
        mimetype: "application/pdf",
        size: buffer.length
      } as Express.Multer.File,
      ticket,
      body: `Segue a nota fiscal de serviço nº ${nota.numeroNfse || ""} da O.S. nº ${os.number}.`,
      autor: AUTOR_SISTEMA
    });
    return { ok: true, via: "midia" };
  }

  // O token não vem no `ticket.whatsapp` — mesma busca do envio da O.S.
  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);
  if (!whatsapp) throw new AppError("ERR_NO_WAPP_FOUND", 404);

  let mediaId: string;
  try {
    mediaId = await uploadOfficialMedia({
      whatsapp,
      fileBuffer: buffer,
      mimetype: "application/pdf",
      filename: nome
    });
  } catch (err) {
    logDeFalhaNoEnvio("EnviarNfseAoClienteService/upload", ticket, err);
    throw new AppError(motivoDaFalhaNoEnvio(err));
  }

  try {
    await EnviarTemplatePeloCanal({
      ticket,
      templateName: cfg!.templateNotaNome,
      languageCode: cfg!.templateNotaIdioma || "pt_BR",
      components: montarComponentes({
        documento: { mediaId, filename: nome },
        manualVariables: variaveis
      }),
      midiaDoHistorico: { mediaType: "document", fileName: arquivo },
      autor: AUTOR_SISTEMA
    });
  } catch (err: any) {
    logger.warn(`[nfse] template "${cfg!.templateNotaNome}" recusado: ${err?.message}`);

    // "Não existe ou não está aprovado" cobre esperar (em análise) e criar
    // outro (reprovado): a consulta à WABA separa os dois.
    const status: any = await statusDoTemplateDaNota(companyId);
    if (status.situacao === "em_analise") {
      return {
        ok: false,
        mensagem: `${quando} O template "${cfg!.templateNotaNome}" está em análise na Meta. Assim que ela aprovar, a nota sai por ele. Enquanto isso, baixe o PDF.`
      };
    }
    if (status.situacao === "reprovado" || status.situacao === "sem_documento") {
      return {
        ok: false,
        mensagem: `${quando} O template "${cfg!.templateNotaNome}" ${
          status.situacao === "sem_documento"
            ? "foi aprovado sem cabeçalho de documento e não leva o PDF"
            : `foi reprovado pela Meta${status.detalhe ? ` (${status.detalhe})` : ""}`
        }. Crie outro com nome diferente em Configurações › Nota fiscal.`
      };
    }
    return {
      ok: false,
      mensagem: `${quando} ${err?.message || "A Meta não aceitou o template."} Baixe o PDF.`
    };
  }

  return { ok: true, via: "template" };
};

export default EnviarNfseAoClienteService;
