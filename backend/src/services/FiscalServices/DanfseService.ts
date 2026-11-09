import AppError from "../../errors/AppError";
import FiscalSetting from "../../models/FiscalSetting";
import ServiceInvoice from "../../models/ServiceInvoice";
import { logger } from "../../utils/logger";
import { credencialDaEmpresa } from "./EmitirNfseService";
import { GerarPdfDaNfseService } from "./PdfDaNfseService";
import { baixarDanfse } from "./sefinNacional";

/*
 * O PDF da nota que sai do CRM (2026-11-09).
 *
 * O DANFSe OFICIAL é o PDF que o próprio portal gera da NFS-e autorizada.
 * Ele é baixado do ADN logo depois da autorização e guardado na linha
 * (`danfsePdf`), porque o endpoint oscila. O PDF que o CRM monta com PDFKit
 * (`PdfDaNfseService`) continua existindo, como AUXILIAR: ele diz no rodapé
 * que não substitui o oficial.
 *
 * | quem pede | sem o oficial |
 * |---|---|
 * | o cliente (envio pelo WhatsApp) | NÃO manda nada, e diz por quê |
 * | o usuário (baixar) | entrega o auxiliar, marcado como auxiliar |
 *
 * O envio exige o oficial porque o que vai para o cliente é o documento
 * fiscal dele; um auxiliar no lugar seria exatamente a dúvida que se quer
 * evitar ("esta é a nota de verdade?").
 */

export interface PdfDaNota {
  buffer: Buffer;
  nome: string;
  oficial: boolean;
  /** Por que o oficial não veio, quando não veio. */
  motivo?: string;
}

const nomeDoArquivo = (nota: ServiceInvoice, oficial: boolean) =>
  `${oficial ? "DANFSe" : "NFSe-auxiliar"}-${nota.numeroNfse || nota.numeroDps}.pdf`;

/** Busca o DANFSe oficial: o guardado, ou do portal (e guarda). */
export const danfseOficial = async (
  nota: ServiceInvoice,
  companyId: number
): Promise<{ pdf: Buffer } | { motivo: string }> => {
  if (nota.danfsePdf && nota.danfsePdf.length) return { pdf: Buffer.from(nota.danfsePdf) };
  if (!nota.chaveAcesso) return { motivo: "A nota não tem chave de acesso." };

  const cfg = await FiscalSetting.findOne({ where: { companyId } });
  if (!cfg) return { motivo: "Configure a nota fiscal em Configurações › Nota fiscal." };

  let cred;
  try {
    cred = credencialDaEmpresa(cfg);
  } catch (err: any) {
    return { motivo: err?.message || "Certificado indisponível." };
  }

  const r = await baixarDanfse(nota.ambiente as any, cred, nota.chaveAcesso);
  if (r.tipo !== "ok") return { motivo: r.motivo };

  await nota.update({ danfsePdf: r.pdf, danfseBaixadoEm: new Date() } as any);
  return { pdf: r.pdf };
};

export const pdfDaNota = async (
  notaId: number | string,
  companyId: number,
  { exigirOficial }: { exigirOficial: boolean }
): Promise<PdfDaNota> => {
  const nota = await ServiceInvoice.findOne({ where: { id: notaId, companyId } });
  if (!nota) throw new AppError("Nota não encontrada.", 404);
  if (!["autorizada", "cancelada"].includes(nota.status)) {
    throw new AppError("Só nota autorizada tem PDF.");
  }

  const oficial = await danfseOficial(nota, companyId);
  if ("pdf" in oficial) {
    return { buffer: oficial.pdf, nome: nomeDoArquivo(nota, true), oficial: true };
  }

  if (exigirOficial) {
    throw new AppError(
      `O portal não entregou o DANFSe oficial agora (${oficial.motivo}). Tente de novo em alguns minutos — o cliente só recebe o documento oficial.`
    );
  }

  logger.warn(`[nfse] nota ${nota.id}: entregando o PDF auxiliar — ${oficial.motivo}`);
  const auxiliar = await GerarPdfDaNfseService(nota.id, companyId);
  return {
    buffer: auxiliar.buffer,
    nome: nomeDoArquivo(nota, false),
    oficial: false,
    motivo: oficial.motivo
  };
};

export default pdfDaNota;
