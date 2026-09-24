import { Request, Response } from "express";
import { Op } from "sequelize";

import AppError from "../errors/AppError";
import QuickMessageCategory from "../models/QuickMessageCategory";
import QuickMessage from "../models/QuickMessage";
import { getIO } from "../libs/socket";

/*
 * Categorias das respostas rápidas (2026-09-24).
 *
 * LER é de todos (a tela e o atalho "/" agrupam por elas); CRIAR, RENOMEAR e
 * APAGAR é do admin — decidido aqui, não só no botão.
 */

const somenteAdmin = (req: Request): void => {
  if (req.user.profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
};

const nomeValido = (valor: unknown): string => {
  const nome = String(valor ?? "").trim().replace(/\s+/g, " ");
  if (!nome) throw new AppError("Informe o nome da categoria.", 400);
  if (nome.length > 60) throw new AppError("Use até 60 caracteres.", 400);
  return nome;
};

/**
 * Nome repetido é recusado com a frase, comparando sem maiúscula nem espaço —
 * em memória, porque `iLike` trataria `%` e `_` como curinga. O índice único
 * é a trava final para dois cliques simultâneos.
 */
const conferirRepetido = async (companyId: number, nome: string, ignorarId?: number) => {
  const existentes = await QuickMessageCategory.findAll({
    where: { companyId, ...(ignorarId ? { id: { [Op.ne]: ignorarId } } : {}) },
    attributes: ["name"]
  });
  const chave = nome.toLowerCase();
  if (existentes.some(c => c.name.trim().toLowerCase() === chave)) {
    throw new AppError("Já existe uma categoria com esse nome.", 400);
  }
};

const avisar = (companyId: number) => {
  try {
    getIO()
      .to(`company-${companyId}-mainchannel`)
      .emit(`company-${companyId}-quickmessageCategory`, { action: "changed" });
  } catch (e) {
    // sem socket (script) — a tela vê no F5
  }
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const categorias = await QuickMessageCategory.findAll({
    where: { companyId },
    attributes: ["id", "name"],
    order: [["name", "ASC"]]
  });

  // Quantas respostas cada uma tem — a tela mostra ao lado do nome, e o admin
  // vê o que perde antes de apagar.
  const contagem = (await QuickMessage.count({
    where: { companyId },
    group: ["categoryId"]
  })) as unknown as Array<{ categoryId: number | null; count: number }>;
  const porCategoria = new Map<number | null, number>();
  for (const c of contagem) porCategoria.set(c.categoryId ?? null, Number(c.count));

  return res.json({
    categorias: categorias.map(c => ({
      id: c.id,
      name: c.name,
      total: porCategoria.get(c.id) || 0
    })),
    semCategoria: porCategoria.get(null) || 0
  });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  somenteAdmin(req);
  const { companyId } = req.user;
  const nome = nomeValido(req.body?.name);
  await conferirRepetido(companyId, nome);

  const categoria = await QuickMessageCategory.create({ companyId, name: nome } as any);
  avisar(companyId);
  return res.status(201).json({ id: categoria.id, name: categoria.name, total: 0 });
};

export const update = async (req: Request, res: Response): Promise<Response> => {
  somenteAdmin(req);
  const { companyId } = req.user;
  const id = Number(req.params.id);
  const nome = nomeValido(req.body?.name);

  const categoria = await QuickMessageCategory.findOne({ where: { id, companyId } });
  if (!categoria) throw new AppError("Categoria não encontrada.", 404);
  await conferirRepetido(companyId, nome, id);

  await categoria.update({ name: nome });
  avisar(companyId);
  return res.json({ id: categoria.id, name: categoria.name });
};

/** Apaga a categoria; as respostas dela ficam "sem categoria" (FK SET NULL). */
export const remove = async (req: Request, res: Response): Promise<Response> => {
  somenteAdmin(req);
  const { companyId } = req.user;
  const id = Number(req.params.id);

  const apagadas = await QuickMessageCategory.destroy({ where: { id, companyId } });
  if (!apagadas) throw new AppError("Categoria não encontrada.", 404);
  avisar(companyId);
  return res.json({ ok: true });
};
