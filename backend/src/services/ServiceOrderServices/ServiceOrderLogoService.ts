import fs from "fs";
import path from "path";
import Setting from "../../models/Setting";
import AppError from "../../errors/AppError";
import { normalizarCor } from "../../helpers/corDaOs";

export const SERVICE_ORDER_LOGO_KEY = "serviceOrderLogo";

// Mesma pasta que o resto dos anexos: `public/` na raiz, servida em
// `${BACKEND_URL}/public/<arquivo>` — é assim que o frontend monta a prévia.
const publicFolder = path.resolve(__dirname, "..", "..", "..", "public");

/**
 * PDFKit desenha **apenas PNG e JPEG**. Aceitar webp ou svg deixaria o upload
 * passar e quebraria só na hora de gerar o PDF, com a O.S. já criada — erro
 * caro e longe da causa. Por isso a validação é aqui, na entrada.
 */
const ALLOWED = ["image/png", "image/jpeg", "image/jpg"];

/**
 * 600 KB, e o limite é sobre o PDF, não sobre a pasta.
 *
 * O PDFKit **embute a imagem como está** — não redimensiona nem recomprime.
 * A logo de 876 KB usada no teste levou o PDF de 3,5 KB para 901 KB, e esse
 * PDF é enviado ao cliente por WhatsApp. Não há como reduzir no servidor: a
 * imagem do backend é `node:20-alpine` e **não tem `sharp`** (conferido dentro
 * do container em 2026-07-30 — ele existe só no node_modules local, como
 * dependência transitiva). Mesma família da armadilha do puppeteer.
 *
 * No PDF a logo é desenhada em 190x44 pontos; acima de ~800px de largura não
 * há ganho visível. 600 KB aceita qualquer logo exportada para web com folga.
 */
const MAX_BYTES = 600 * 1024;

export interface ServiceOrderLogo {
  fileName: string | null;
}

const settingFor = (companyId: number) =>
  Setting.findOne({ where: { companyId, key: SERVICE_ORDER_LOGO_KEY } });

const removeFile = (fileName?: string | null) => {
  if (!fileName) return;
  const filePath = path.resolve(publicFolder, path.basename(fileName));
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (err) {
    // Arquivo órfão não justifica derrubar a operação: a configuração já foi
    // trocada e o PDF vai usar a logo nova de qualquer forma.
  }
};

export const ShowServiceOrderLogoService = async (
  companyId: number
): Promise<ServiceOrderLogo> => {
  const setting = await settingFor(companyId);
  const fileName = setting?.value || null;

  // Registro apontando para arquivo que não existe mais (restauração de
  // backup, limpeza manual da pasta) devolve vazio em vez de um link quebrado.
  if (fileName && !fs.existsSync(path.resolve(publicFolder, fileName))) {
    return { fileName: null };
  }

  return { fileName };
};

export const SaveServiceOrderLogoService = async (
  companyId: number,
  file: Express.Multer.File
): Promise<ServiceOrderLogo> => {
  if (!file) {
    throw new AppError("ERR_NO_FILE_UPLOADED", 400);
  }

  const cleanup = () => {
    try {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    } catch (err) {
      /* nada a fazer */
    }
  };

  if (!ALLOWED.includes(file.mimetype)) {
    cleanup();
    throw new AppError("ERR_LOGO_INVALID_TYPE", 400);
  }

  if (file.size > MAX_BYTES) {
    cleanup();
    throw new AppError("ERR_LOGO_TOO_LARGE", 400);
  }

  // Nome próprio, com a empresa no prefixo: o multer usa o nome original do
  // arquivo, e duas empresas subindo "logo.png" sobrescreveriam uma à outra.
  const ext = file.mimetype === "image/png" ? "png" : "jpg";
  const fileName = `os-logo-${companyId}-${Date.now()}.${ext}`;
  const destino = path.resolve(publicFolder, fileName);

  fs.renameSync(file.path, destino);

  const anterior = await settingFor(companyId);
  removeFile(anterior?.value);

  if (anterior) {
    await anterior.update({ value: fileName });
  } else {
    await Setting.create({
      companyId,
      key: SERVICE_ORDER_LOGO_KEY,
      value: fileName
    } as any);
  }

  return { fileName };
};

export const RemoveServiceOrderLogoService = async (
  companyId: number
): Promise<void> => {
  const setting = await settingFor(companyId);
  if (!setting) return;

  removeFile(setting.value);
  await setting.destroy();
};

/**
 * Caminho absoluto da logo para o gerador de PDF, ou `null` quando a empresa
 * não configurou nenhuma. Nunca lança: um problema com a imagem não pode
 * impedir a emissão da O.S.
 */
export const resolveServiceOrderLogoPath = async (
  companyId: number
): Promise<string | null> => {
  try {
    const { fileName } = await ShowServiceOrderLogoService(companyId);
    if (!fileName) return null;
    return path.resolve(publicFolder, fileName);
  } catch (err) {
    return null;
  }
};

// ---------- Cor da marca no PDF ----------

export const SERVICE_ORDER_COLOR_KEY = "serviceOrderColor";

/** A cor gravada, ou `null` quando a empresa usa o padrão. */
export const ShowServiceOrderColorService = async (
  companyId: number
): Promise<string | null> => {
  const setting = await Setting.findOne({
    where: { companyId, key: SERVICE_ORDER_COLOR_KEY }
  });
  return normalizarCor(setting?.value);
};

/**
 * `null` (ou vazio) volta ao roxo padrão, apagando a chave. Valor que não é
 * cor é RECUSADO, não gravado: gravado, cairia no padrão calado na leitura, e
 * a tela mostraria uma cor que o PDF não usa.
 */
export const SaveServiceOrderColorService = async (
  companyId: number,
  valor: unknown
): Promise<string | null> => {
  const setting = await Setting.findOne({
    where: { companyId, key: SERVICE_ORDER_COLOR_KEY }
  });

  if (valor === null || valor === undefined || valor === "") {
    if (setting) await setting.destroy();
    return null;
  }

  const cor = normalizarCor(valor);
  if (!cor) throw new AppError("Cor inválida. Use o formato #RRGGBB.", 400);

  if (setting) await setting.update({ value: cor });
  else
    await Setting.create({
      companyId,
      key: SERVICE_ORDER_COLOR_KEY,
      value: cor
    } as any);

  return cor;
};

/** Para o gerador do PDF. Nunca lança: na dúvida, o roxo de sempre. */
export const resolveServiceOrderColor = async (
  companyId: number
): Promise<string | null> => {
  try {
    return await ShowServiceOrderColorService(companyId);
  } catch (err) {
    return null;
  }
};
