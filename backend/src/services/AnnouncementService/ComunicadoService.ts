import { Op, fn, col } from "sequelize";
import fs from "fs";
import path from "path";
import Announcement from "../../models/Announcement";
import AnnouncementView from "../../models/AnnouncementView";
import User from "../../models/User";
import AppError from "../../errors/AppError";
import {
  DIAS_EM_EXIBICAO,
  EMPRESA_ADMINISTRADORA,
  MAXIMO_NA_JANELA,
  SITUACOES,
  SituacaoDoComunicado,
  UsuarioDoComunicado,
  alcancaUsuario,
  lerCompanyIds,
  normalizarComunicado
} from "../../helpers/comunicado";

/*
 * Comunicados do sistema. Nascem PENDENTES na Empresa 1 e só chegam aos
 * clientes quando alguém de lá aprova. Ver o CLAUDE.md, "Comunicados".
 */

// O que a janela e o sininho recebem — montado por inclusão.
export const paraCliente = (a: Announcement) => ({
  id: a.id,
  title: a.title,
  text: a.text,
  mediaPath: a.mediaPath,
  mediaName: a.mediaName,
  ctaLabel: a.ctaLabel,
  ctaUrl: a.ctaUrl,
  publishedAt: a.publishedAt,
  createdAt: a.createdAt
});

export const paraAdmin = (a: Announcement, vistos = 0, cliques = 0) => ({
  ...paraCliente(a),
  approvalStatus: a.approvalStatus,
  companyIds: lerCompanyIds(a.companyIds),
  onlyAdmins: a.onlyAdmins,
  approvedByName: a.approvedByName,
  updatedAt: a.updatedAt,
  views: vistos,
  clicks: cliques
});

const erroDeValidacao = (erros: string[]) => new AppError(erros.join(" "), 400);

export const listarParaAdmin = async (situacao?: string) => {
  const where: any = {};
  if (situacao && (SITUACOES as readonly string[]).includes(situacao)) {
    where.approvalStatus = situacao;
  }
  const registros = await Announcement.findAll({
    where,
    order: [["createdAt", "DESC"]],
    limit: 200
  });

  const ids = registros.map(r => r.id);
  const contagens: any[] = ids.length
    ? await AnnouncementView.findAll({
        attributes: ["announcementId", [fn("COUNT", col("id")), "vistos"]],
        where: { announcementId: { [Op.in]: ids } },
        group: ["announcementId"],
        raw: true
      })
    : [];
  const cliques: any[] = ids.length
    ? await AnnouncementView.findAll({
        attributes: ["announcementId", [fn("COUNT", col("id")), "cliques"]],
        where: { announcementId: { [Op.in]: ids }, clickedCta: true },
        group: ["announcementId"],
        raw: true
      })
    : [];
  const vistosPor = new Map(contagens.map(c => [Number(c.announcementId), Number(c.vistos)]));
  const cliquesPor = new Map(cliques.map(c => [Number(c.announcementId), Number(c.cliques)]));

  const contagemPorSituacao: any[] = await Announcement.findAll({
    attributes: ["approvalStatus", [fn("COUNT", col("id")), "total"]],
    group: ["approvalStatus"],
    raw: true
  });

  return {
    records: registros.map(r =>
      paraAdmin(r, vistosPor.get(r.id) || 0, cliquesPor.get(r.id) || 0)
    ),
    counts: Object.fromEntries(
      contagemPorSituacao.map(c => [c.approvalStatus, Number(c.total)])
    )
  };
};

export const criarComunicado = async (corpo: any, criadoPor?: number) => {
  const { dados, erros } = normalizarComunicado(corpo);
  if (!dados) throw erroDeValidacao(erros);
  const registro = await Announcement.create({
    ...dados,
    companyIds: dados.companyIds ? JSON.stringify(dados.companyIds) : null,
    priority: 1,
    status: false,
    approvalStatus: "pendente",
    companyId: EMPRESA_ADMINISTRADORA
  } as any);
  return registro;
};

export const editarComunicado = async (id: number | string, corpo: any) => {
  const registro = await Announcement.findByPk(id);
  if (!registro) throw new AppError("Comunicado não encontrado.", 404);
  if (registro.approvalStatus === "arquivado")
    throw new AppError("Comunicado arquivado não é editado. Crie outro.", 400);
  const { dados, erros } = normalizarComunicado(corpo);
  if (!dados) throw erroDeValidacao(erros);
  await registro.update({
    ...dados,
    companyIds: dados.companyIds ? JSON.stringify(dados.companyIds) : null
  } as any);
  return registro;
};

/*
 * Muda a situação. Aprovar carimba quem e quando, e marca como visto para
 * quem aprovou (ele acabou de ler — a janela não precisa abrir para ele).
 */
export const mudarSituacao = async (
  id: number | string,
  situacao: SituacaoDoComunicado,
  quem: { id: number; name?: string; companyId: number }
) => {
  const registro = await Announcement.findByPk(id);
  if (!registro) throw new AppError("Comunicado não encontrado.", 404);

  const permitidas: Record<SituacaoDoComunicado, string[]> = {
    aprovado: ["pendente", "recusado", "arquivado"],
    recusado: ["pendente"],
    arquivado: ["aprovado", "pendente", "recusado"],
    pendente: ["recusado"]
  };
  if (!permitidas[situacao].includes(registro.approvalStatus)) {
    throw new AppError(
      `Um comunicado ${registro.approvalStatus} não pode virar ${situacao}.`,
      400
    );
  }

  const mudanca: any = { approvalStatus: situacao, status: situacao === "aprovado" };
  if (situacao === "aprovado") {
    mudanca.publishedAt = new Date();
    mudanca.approvedById = quem.id;
    mudanca.approvedByName = quem.name || null;
  }
  await registro.update(mudanca);

  if (situacao === "aprovado") {
    await AnnouncementView.findOrCreate({
      where: { announcementId: registro.id, userId: quem.id },
      defaults: {
        announcementId: registro.id,
        userId: quem.id,
        companyId: quem.companyId,
        clickedCta: false
      } as any
    }).catch(() => undefined);
  }
  return registro;
};

export const apagarComunicado = async (id: number | string) => {
  const registro = await Announcement.findByPk(id);
  if (!registro) throw new AppError("Comunicado não encontrado.", 404);
  if (registro.approvalStatus === "aprovado")
    throw new AppError("Arquive o comunicado publicado em vez de apagar.", 400);
  if (registro.mediaPath) {
    const arquivo = path.resolve("public", path.basename(registro.mediaPath));
    if (fs.existsSync(arquivo)) fs.unlinkSync(arquivo);
  }
  await registro.destroy();
};

// Aprovados nos últimos DIAS_EM_EXIBICAO dias, para o público do usuário.
const aprovadosParaUsuario = async (usuario: UsuarioDoComunicado) => {
  const desde = new Date(Date.now() - DIAS_EM_EXIBICAO * 86400000);
  const aprovados = await Announcement.findAll({
    where: { approvalStatus: "aprovado", publishedAt: { [Op.gte]: desde } },
    order: [["publishedAt", "ASC"]]
  });
  return aprovados.filter(a => alcancaUsuario(a as any, usuario));
};

// O que a janela de abertura mostra: aprovados que este usuário ainda não viu.
export const pendentesDoUsuario = async (
  userId: number,
  usuario: UsuarioDoComunicado
) => {
  const candidatos = await aprovadosParaUsuario(usuario);
  if (!candidatos.length) return [];
  const vistos = await AnnouncementView.findAll({
    attributes: ["announcementId"],
    where: { userId, announcementId: { [Op.in]: candidatos.map(c => c.id) } },
    raw: true
  });
  const jaViu = new Set(vistos.map((v: any) => Number(v.announcementId)));
  return candidatos
    .filter(c => !jaViu.has(c.id))
    .slice(0, MAXIMO_NA_JANELA)
    .map(paraCliente);
};

// O sininho: todos os aprovados do público, do mais novo para o mais antigo.
export const historicoDoUsuario = async (usuario: UsuarioDoComunicado) => {
  const aprovados = await Announcement.findAll({
    where: { approvalStatus: "aprovado" },
    order: [["publishedAt", "DESC"]],
    limit: 50
  });
  return aprovados.filter(a => alcancaUsuario(a as any, usuario)).map(paraCliente);
};

export const marcarComoVisto = async (
  announcementId: number,
  userId: number,
  companyId: number,
  clicou: boolean
) => {
  const registro = await Announcement.findByPk(announcementId);
  if (!registro || registro.approvalStatus !== "aprovado") return;
  const [visto, criado] = await AnnouncementView.findOrCreate({
    where: { announcementId, userId },
    defaults: { announcementId, userId, companyId, clickedCta: clicou } as any
  });
  if (!criado && clicou && !visto.clickedCta) await visto.update({ clickedCta: true });
};

export const usuarioDoToken = async (req: {
  user: { id: string | number; companyId: number; profile: string };
}): Promise<UsuarioDoComunicado & { id: number; name: string }> => {
  const u = await User.findByPk(req.user.id, { attributes: ["id", "name", "super"] });
  return {
    id: Number(req.user.id),
    name: u?.name || "",
    companyId: Number(req.user.companyId),
    profile: req.user.profile,
    super: Boolean(u?.super)
  };
};
