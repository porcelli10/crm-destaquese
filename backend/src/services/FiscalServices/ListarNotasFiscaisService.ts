import JSZip from "jszip";
import { Op, WhereOptions, fn, col } from "sequelize";

import AppError from "../../errors/AppError";
import ServiceInvoice from "../../models/ServiceInvoice";
import ServiceOrder from "../../models/ServiceOrder";
import { ehDataCivil, fimDoDia, inicioDoDia } from "../../helpers/periodoDoRelatorio";
import { notaParaTela } from "./EmitirNfseService";

/*
 * A tela de notas fiscais e o pacote de XMLs para o contador.
 *
 * O período corta pela data de EMISSÃO (`createdAt`), no dia civil do Brasil
 * — o mesmo `inicioDoDia`/`fimDoDia` dos Relatórios. O resumo vem do banco
 * sobre o MESMO filtro da lista, senão o total diria uma coisa e a tabela
 * outra.
 */

const STATUS = ["processando", "autorizada", "rejeitada", "cancelada"];
const POR_PAGINA = 30;

export interface FiltroDeNotas {
  companyId: number;
  de?: string;
  ate?: string;
  status?: string;
  ambiente?: string;
}

const montarWhere = (f: FiltroDeNotas): WhereOptions => {
  if (f.de && !ehDataCivil(f.de)) throw new AppError("Data inicial inválida (use AAAA-MM-DD).");
  if (f.ate && !ehDataCivil(f.ate)) throw new AppError("Data final inválida (use AAAA-MM-DD).");

  const where: any = { companyId: f.companyId };
  const datas: any = {};
  if (f.de) datas[Op.gte] = inicioDoDia(f.de);
  if (f.ate) datas[Op.lte] = fimDoDia(f.ate);
  if (f.de || f.ate) where.createdAt = datas;
  if (f.status && STATUS.includes(f.status)) where.status = f.status;
  if (f.ambiente === "producao" || f.ambiente === "homologacao") where.ambiente = f.ambiente;
  return where;
};

export const ListarNotasFiscaisService = async (
  f: FiltroDeNotas & { pagina?: number }
) => {
  const where = montarWhere(f);
  const pagina = Math.max(Number(f.pagina) || 1, 1);

  const [{ rows, count }, porStatus] = await Promise.all([
    ServiceInvoice.findAndCountAll({
      where,
      // O PDF oficial é guardado na linha; a lista não precisa dele.
      attributes: { exclude: ["danfsePdf"] },
      include: [
        { model: ServiceOrder, attributes: ["id", "number"], required: false }
      ],
      order: [["createdAt", "DESC"]],
      limit: POR_PAGINA,
      offset: (pagina - 1) * POR_PAGINA
    }),
    ServiceInvoice.findAll({
      where,
      attributes: ["status", [fn("count", col("id")), "quantidade"], [fn("sum", col("valorServico")), "valor"]],
      group: ["status"],
      raw: true
    }) as any
  ]);

  const resumo: Record<string, { quantidade: number; valor: number }> = {};
  STATUS.forEach(s => {
    resumo[s] = { quantidade: 0, valor: 0 };
  });
  (porStatus as any[]).forEach(l => {
    resumo[l.status] = {
      quantidade: Number(l.quantidade) || 0,
      valor: Math.round((Number(l.valor) || 0) * 100) / 100
    };
  });

  return {
    notas: rows.map(n => ({
      ...notaParaTela(n),
      osNumero: (n as any).serviceOrder?.number || null
    })),
    total: count,
    pagina,
    porPagina: POR_PAGINA,
    resumo
  };
};

/**
 * Os XMLs do período num zip: as notas AUTORIZADAS e as CANCELADAS (com o
 * evento de cancelamento ao lado). Rejeitada e processando não são documento
 * fiscal e ficam de fora.
 */
export const ZipDosXmlsService = async (f: FiltroDeNotas): Promise<Buffer> => {
  const where: any = montarWhere({ ...f, status: undefined });
  where.status = { [Op.in]: ["autorizada", "cancelada"] };

  const notas = await ServiceInvoice.findAll({
    where,
    attributes: { exclude: ["danfsePdf"] },
    order: [["createdAt", "ASC"]]
  });
  if (!notas.length) throw new AppError("Nenhuma nota autorizada ou cancelada no período.");

  const zip = new JSZip();
  notas.forEach(n => {
    const base = `NFSe-${n.numeroNfse || n.numeroDps}-${n.chaveAcesso || n.idDps}`;
    zip.file(`${base}.xml`, n.nfseXml || n.dpsXml);
    if (n.status === "cancelada" && n.eventoCancelamentoXml) {
      zip.file(`${base}-cancelamento.xml`, n.eventoCancelamentoXml);
    }
  });
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
};
