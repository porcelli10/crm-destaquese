import PDFDocument from "pdfkit";

import AppError from "../../errors/AppError";
import FiscalSetting from "../../models/FiscalSetting";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { CATEGORIA, componentesDoTemplate } from "../../helpers/templateDaOs";
import {
  CORPO_DA_NOTA,
  EXEMPLOS_DA_NOTA,
  NOME_SUGERIDO_DA_NOTA,
  normalizarNomeDeTemplate
} from "../../helpers/templateDaNota";
import {
  createOfficialTemplate,
  uploadHandleParaTemplate
} from "../WABAServices/whatsappOfficialApi";
import StatusDoTemplateDaOsService from "../ServiceOrderServices/StatusDoTemplateDaOsService";

/*
 * O template que leva o PDF da NFS-e fora da janela de 24h. É o mesmo desenho
 * do template da O.S. (cabeçalho DOCUMENT, categoria UTILITY), criado pelo
 * próprio CRM na WABA da loja, com o corpo fixo de `CORPO_DA_NOTA`.
 *
 * Nasce PENDING: até a Meta aprovar, o envio fora da janela devolve a frase
 * "em análise" e a pessoa baixa o PDF.
 */

/** PDF de exemplo para a revisão da Meta — sem dado de cliente nenhum. */
const pdfDeExemplo = (): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: "A4", margin: 56 });
      const partes: Buffer[] = [];
      doc.on("data", (p: Buffer) => partes.push(p));
      doc.on("end", () => resolve(Buffer.concat(partes)));
      doc.on("error", reject);
      doc
        .fontSize(20)
        .text("Nota Fiscal de Serviço")
        .moveDown(0.5)
        .fontSize(11)
        .text("Documento de exemplo, enviado apenas para a revisão do modelo de mensagem.")
        .moveDown(1)
        .text("Número: 0")
        .text("Valor: R$ 0,00");
      doc.end();
    } catch (err) {
      reject(err);
    }
  });

export const criarTemplateDaNota = async (
  companyId: number,
  nomePedido?: string
): Promise<{ nome: string; status: string }> => {
  const nome = normalizarNomeDeTemplate(nomePedido) || NOME_SUGERIDO_DA_NOTA;

  const whatsapp = await Whatsapp.findOne({
    where: { companyId, channel: "official" },
    order: [["updatedAt", "DESC"]]
  });
  if (!whatsapp) {
    throw new AppError("Esta empresa não tem conexão oficial do WhatsApp — template só existe no canal oficial.");
  }
  if (!whatsapp.officialWabaId) {
    throw new AppError(
      "A conexão oficial não tem o id da conta do WhatsApp (WABA) gravado. Reconecte pelo Facebook para criar templates."
    );
  }

  let headerHandle: string;
  try {
    headerHandle = await uploadHandleParaTemplate({
      whatsapp,
      fileBuffer: await pdfDeExemplo(),
      mimetype: "application/pdf",
      filename: "exemplo-nota-fiscal.pdf"
    });
  } catch (err: any) {
    throw new AppError(
      err?.response?.data?.error?.message || err?.message || "Não foi possível enviar o anexo de exemplo para a Meta."
    );
  }

  let criado: any;
  try {
    criado = await createOfficialTemplate({
      whatsapp,
      name: nome,
      category: CATEGORIA,
      language: "pt_BR",
      components: componentesDoTemplate({
        corpo: CORPO_DA_NOTA,
        headerHandle,
        exemplos: EXEMPLOS_DA_NOTA
      })
    });
  } catch (err: any) {
    logger.error(
      `[nfse] a Meta recusou o template "${nome}" (empresa ${companyId}): ${JSON.stringify(
        err?.response?.data || err?.message
      ).slice(0, 600)}`
    );
    throw new AppError(
      err?.response?.data?.error?.error_user_msg ||
        err?.response?.data?.error?.message ||
        "A Meta não aceitou o template."
    );
  }

  // Grava já apontando para ele: quando a Meta aprovar, a nota passa a sair
  // fora da janela sem ninguém voltar aqui.
  const [cfg] = await FiscalSetting.findOrCreate({
    where: { companyId },
    defaults: { companyId } as any
  });
  await cfg.update({ templateNotaNome: nome, templateNotaIdioma: "pt_BR" } as any);

  logger.info(`[nfse] template "${nome}" criado na empresa ${companyId} (${criado?.status || "PENDING"})`);
  return { nome, status: criado?.status || "PENDING" };
};

/** Em que pé está o template configurado: aprovado, em análise, reprovado... */
export const statusDoTemplateDaNota = async (companyId: number) => {
  const cfg = await FiscalSetting.findOne({ where: { companyId } });
  if (!cfg?.templateNotaNome) return { situacao: "nao_configurado" };
  return StatusDoTemplateDaOsService(companyId, {
    enabled: true,
    name: cfg.templateNotaNome,
    languageCode: cfg.templateNotaIdioma || "pt_BR",
    variables: []
  });
};
