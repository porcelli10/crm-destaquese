import fs from "fs";
import path from "path";

import AppError from "../../errors/AppError";
import Setting from "../../models/Setting";
import {
  ApresentacaoDaLoja,
  aplicarTextos,
  lerApresentacao,
  temApresentacao
} from "../../helpers/apresentacaoDaLoja";

/**
 * A apresentação da loja na O.S.: foto da fachada, foto do dono e o texto.
 * Regras puras em `helpers/apresentacaoDaLoja.ts`.
 *
 * As fotos seguem a régua da logo (`ServiceOrderLogoService`): PNG ou JPEG
 * (o PDFKit não desenha outro formato) e teto de tamanho, porque o PDFKit
 * embute a imagem como está e o PDF vai ao cliente pelo WhatsApp. A tela já
 * reduz a foto no navegador; o teto aqui é a rede para quem chamar a rota
 * direto.
 */

export const APRESENTACAO_KEY = "serviceOrderBranding";

export const TIPOS_DE_FOTO = ["facade", "owner"] as const;
export type TipoDeFoto = typeof TIPOS_DE_FOTO[number];

const CAMPO_DA_FOTO: Record<TipoDeFoto, "facadeFile" | "ownerFile"> = {
  facade: "facadeFile",
  owner: "ownerFile"
};

const ALLOWED = ["image/png", "image/jpeg", "image/jpg"];
const MAX_BYTES = 700 * 1024;

const publicFolder = path.resolve(__dirname, "..", "..", "..", "public");

const settingDe = (companyId: number) =>
  Setting.findOne({ where: { companyId, key: APRESENTACAO_KEY } });

const gravar = async (companyId: number, dados: ApresentacaoDaLoja) => {
  const setting = await settingDe(companyId);
  const valor = JSON.stringify(dados);
  if (setting) await setting.update({ value: valor });
  else await Setting.create({ companyId, key: APRESENTACAO_KEY, value: valor } as any);
};

const apagarArquivo = (nome?: string | null) => {
  if (!nome) return;
  try {
    const caminho = path.resolve(publicFolder, path.basename(nome));
    if (fs.existsSync(caminho)) fs.unlinkSync(caminho);
  } catch (err) {
    // Arquivo órfão não derruba a troca: a configuração já aponta para o novo.
  }
};

const existe = (nome: string | null): boolean =>
  Boolean(nome) && fs.existsSync(path.resolve(publicFolder, nome as string));

export const ShowApresentacaoService = async (
  companyId: number
): Promise<ApresentacaoDaLoja> => {
  const setting = await settingDe(companyId);
  const dados = lerApresentacao(setting?.value);
  // Arquivo que sumiu (restauração, limpeza da pasta) volta vazio, não como
  // link quebrado.
  if (!existe(dados.facadeFile)) dados.facadeFile = null;
  if (!existe(dados.ownerFile)) dados.ownerFile = null;
  return dados;
};

export const SalvarTextosDaApresentacaoService = async (
  companyId: number,
  corpo: any
): Promise<ApresentacaoDaLoja> => {
  const atual = await ShowApresentacaoService(companyId);
  const novo = aplicarTextos(atual, corpo);
  await gravar(companyId, novo);
  return novo;
};

export const SalvarFotoDaApresentacaoService = async (
  companyId: number,
  tipo: string,
  file: Express.Multer.File
): Promise<ApresentacaoDaLoja> => {
  const descartar = () => {
    try {
      if (file?.path && fs.existsSync(file.path)) fs.unlinkSync(file.path);
    } catch (err) {
      /* nada a fazer */
    }
  };

  if (!TIPOS_DE_FOTO.includes(tipo as TipoDeFoto)) {
    descartar();
    throw new AppError("Tipo de foto inválido.", 400);
  }
  if (!file) throw new AppError("ERR_NO_FILE_UPLOADED", 400);
  if (!ALLOWED.includes(file.mimetype)) {
    descartar();
    throw new AppError("Envie a foto em JPG ou PNG.", 400);
  }
  if (file.size > MAX_BYTES) {
    descartar();
    throw new AppError("Foto grande demais (máximo 700 KB).", 400);
  }

  // Nome próprio com a empresa e o tipo: o multer grava com o nome original,
  // e duas empresas subindo "fachada.jpg" se sobrescreveriam.
  const ext = file.mimetype === "image/png" ? "png" : "jpg";
  const nome = `os-${tipo}-${companyId}-${Date.now()}.${ext}`;
  fs.renameSync(file.path, path.resolve(publicFolder, nome));

  const atual = await ShowApresentacaoService(companyId);
  const campo = CAMPO_DA_FOTO[tipo as TipoDeFoto];
  const anterior = atual[campo];
  const novo = { ...atual, [campo]: nome };
  await gravar(companyId, novo);
  // Só depois de gravar: falhando a gravação, a foto antiga continua valendo.
  apagarArquivo(anterior);
  return novo;
};

export const RemoverFotoDaApresentacaoService = async (
  companyId: number,
  tipo: string
): Promise<ApresentacaoDaLoja> => {
  if (!TIPOS_DE_FOTO.includes(tipo as TipoDeFoto)) {
    throw new AppError("Tipo de foto inválido.", 400);
  }
  const atual = await ShowApresentacaoService(companyId);
  const campo = CAMPO_DA_FOTO[tipo as TipoDeFoto];
  const anterior = atual[campo];
  const novo = { ...atual, [campo]: null };
  await gravar(companyId, novo);
  apagarArquivo(anterior);
  return novo;
};

export interface ApresentacaoParaPdf {
  title: string;
  text: string;
  ownerName: string;
  ownerRole: string;
  facadePath: string | null;
  ownerPath: string | null;
}

/** Para o PDF. Nunca lança: problema aqui não impede emitir a O.S. */
export const resolverApresentacaoParaPdf = async (
  companyId: number
): Promise<ApresentacaoParaPdf | null> => {
  try {
    const a = await ShowApresentacaoService(companyId);
    if (!temApresentacao(a)) return null;
    return {
      title: a.title,
      text: a.text,
      ownerName: a.ownerName,
      ownerRole: a.ownerRole,
      facadePath: a.facadeFile ? path.resolve(publicFolder, a.facadeFile) : null,
      ownerPath: a.ownerFile ? path.resolve(publicFolder, a.ownerFile) : null
    };
  } catch (err) {
    return null;
  }
};

const urlPublica = (nome: string | null): string | null => {
  const base = process.env.BACKEND_URL;
  if (!nome || !base) return null;
  return `${base.replace(/\/+$/, "")}/public/${encodeURIComponent(nome)}`;
};

/** Para a página pública da O.S.: URLs, nunca caminho de disco. */
export const apresentacaoParaPaginaPublica = async (companyId: number) => {
  try {
    const a = await ShowApresentacaoService(companyId);
    if (!temApresentacao(a)) return null;
    return {
      title: a.title,
      text: a.text,
      ownerName: a.ownerName,
      ownerRole: a.ownerRole,
      facadeUrl: urlPublica(a.facadeFile),
      ownerUrl: urlPublica(a.ownerFile)
    };
  } catch (err) {
    return null;
  }
};
