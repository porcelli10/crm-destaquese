import fs from "fs";
import path from "path";

import AppError from "../../errors/AppError";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { canalTemJanela, janelaAberta } from "../../helpers/janelaDeConversa";
import ServiceInvoice from "../../models/ServiceInvoice";
import ServiceOrder from "../../models/ServiceOrder";
import { ultimaEntradaDoTicket } from "../MessageServices/UltimaEntradaDoTicketService";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMedia from "../WbotServices/SendWhatsAppMedia";
import ResolverDestinoDaOsService from "../ServiceOrderServices/ResolverDestinoDaOsService";
import { quandoOClienteEscreveu } from "../ServiceOrderServices/SendServiceOrderPdfService";
import { GerarPdfDaNfseService } from "./PdfDaNfseService";

/*
 * Manda o PDF da NFS-e ao cliente pelo WhatsApp do atendimento da O.S.
 *
 * Só DENTRO da janela de 24h, por decisão: fora dela a Meta recusa arquivo
 * livre, e o caminho por template (o da O.S.) pede um template aprovado
 * próprio para a nota. Fora da janela a resposta diz isso e a pessoa baixa o
 * PDF para mandar por onde puder — devolver, não lançar, pela mesma razão do
 * envio da O.S.: o próximo passo precisa estar na tela.
 *
 * O PDF vai para a RAIZ de `public/`: os senders gravam só o basename no
 * `mediaUrl`, e numa subpasta o download dentro do CRM quebraria.
 */

const pasta = path.resolve(__dirname, "..", "..", "..", "public");

export const EnviarNfseAoClienteService = async (
  notaId: number | string,
  companyId: number
): Promise<{ ok: boolean; mensagem?: string }> => {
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

  const destino = await ResolverDestinoDaOsService({ serviceOrder: os, companyId });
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
  if (canalTemJanela(canal) && !janelaAberta(ultimaEntrada)) {
    return {
      ok: false,
      mensagem: `${quandoOClienteEscreveu(ultimaEntrada)} Fora da janela de 24h o WhatsApp não aceita arquivo. Baixe o PDF, ou mande quando o cliente escrever.`
    };
  }

  const { buffer, nome } = await GerarPdfDaNfseService(nota.id, companyId);
  const arquivo = `nfse-${companyId}-${nota.id}-${Date.now()}.pdf`;
  const caminho = path.resolve(pasta, arquivo);
  fs.writeFileSync(caminho, buffer);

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

  return { ok: true };
};

export default EnviarNfseAoClienteService;
