import { Request, Response } from "express";
import { Op } from "sequelize";
import Announcement from "../models/Announcement";
import Company from "../models/Company";
import Whatsapp from "../models/Whatsapp";
import AppError from "../errors/AppError";
import { EMPRESA_ADMINISTRADORA, lerCompanyIds } from "../helpers/comunicado";

/*
 * GET /api/comunicados?desde=<ISO> — comunicados APROVADOS (novidades do CRM), 01/12/2026.
 * Quem lê é o Rafael (agente da agência), com o token de uma conexão da EMPRESA 1: cada novidade aprovada vira uma task
 * para o Fellipe entender e responder o cliente. Conexão de outra empresa → 403 (o comunicado ainda pode ser de outro
 * público). Só leitura. O tokenAuth troca req.params por { whatsappId }; o filtro vem da query.
 */
export const listarAprovados = async (req: Request, res: Response): Promise<Response> => {
  const whatsappId = Number((req.params as unknown as { whatsappId: number }).whatsappId);
  const conexao = await Whatsapp.findByPk(whatsappId, { attributes: ["companyId"] });
  if (!conexao || Number(conexao.companyId) !== EMPRESA_ADMINISTRADORA) throw new AppError("ERR_SO_EMPRESA_ADMINISTRADORA", 403);

  const desde = new Date(String(req.query.desde || ""));
  const where: any = { approvalStatus: "aprovado" };
  if (!Number.isNaN(desde.getTime())) where.publishedAt = { [Op.gte]: desde };
  const lista = await Announcement.findAll({ where, order: [["publishedAt", "ASC"]], limit: 50 });

  const ids = [...new Set(lista.flatMap(a => lerCompanyIds(a.companyIds) || []))];
  const nomes = ids.length ? Object.fromEntries((await Company.findAll({ where: { id: ids }, attributes: ["id", "name"] })).map(c => [c.id, c.name])) : {};

  return res.status(200).json({
    comunicados: lista.map(a => {
      const empresas = lerCompanyIds(a.companyIds);
      return {
        id: a.id, title: a.title, text: a.text, ctaLabel: a.ctaLabel, ctaUrl: a.ctaUrl,
        publishedAt: a.publishedAt, approvedByName: a.approvedByName, onlyAdmins: Boolean(a.onlyAdmins),
        empresas: empresas ? empresas.map(id => ({ id, nome: nomes[id] || null })) : null // null = todas
      };
    })
  });
};
