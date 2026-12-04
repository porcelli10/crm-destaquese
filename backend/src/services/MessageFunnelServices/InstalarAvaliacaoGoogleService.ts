import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import {
  createOfficialTemplate,
  listOfficialTemplates
} from "../WABAServices/whatsappOfficialApi";
import { linkGoogleDaEmpresa, templateAvaliacaoGoogle } from "./templateAvaliacaoGoogle";

/**
 * Cria o `avaliacao_google` nas conexões oficiais da empresa que ainda não o
 * têm, com o link do cadastro (2026-12-04). É o que roda quando o link é
 * salvo na tela de Empresas.
 *
 * Uma vez por WABA (template é da conta, não do número). Conta que já tem um
 * `avaliacao_google` em qualquer idioma ou situação é pulada — a mesma régua
 * do modelo de Kanban: recriar daria "nome em uso", e um reprovado se resolve
 * com outro nome, não reenviando o mesmo.
 *
 * Nunca lança.
 */
export interface ResultadoAvaliacaoGoogle {
  criados: number[];
  jaTinham: number[];
  falhas: { whatsappId: number; motivo: string }[];
  semLink?: boolean;
}

const InstalarAvaliacaoGoogleService = async (
  companyId: number
): Promise<ResultadoAvaliacaoGoogle> => {
  const r: ResultadoAvaliacaoGoogle = { criados: [], jaTinham: [], falhas: [] };

  const modelo = templateAvaliacaoGoogle(await linkGoogleDaEmpresa(companyId));
  if (!modelo) return { ...r, semLink: true };

  let conexoes: Whatsapp[] = [];
  try {
    conexoes = await Whatsapp.findAll({
      where: { companyId, channel: "official" },
      order: [["id", "ASC"]]
    });
  } catch (err: any) {
    r.falhas.push({ whatsappId: 0, motivo: err?.message || String(err) });
    return r;
  }

  const wabas = new Set<string>();
  for (const w of conexoes) {
    if ((w as any).somentePonte) continue;
    if (!w.officialWabaId || !w.officialAccessToken) continue;
    if (wabas.has(w.officialWabaId)) continue;
    wabas.add(w.officialWabaId);

    try {
      // eslint-disable-next-line no-await-in-loop
      const existentes = await listOfficialTemplates(w);
      if ((existentes || []).some((t: any) => t?.name === modelo.name)) {
        r.jaTinham.push(w.id);
        continue;
      }
      // eslint-disable-next-line no-await-in-loop
      await createOfficialTemplate({
        whatsapp: w,
        name: modelo.name,
        category: modelo.category,
        language: "pt_BR",
        components: modelo.components
      });
      r.criados.push(w.id);
    } catch (err: any) {
      r.falhas.push({
        whatsappId: w.id,
        motivo:
          err?.response?.data?.error?.error_user_msg ||
          err?.response?.data?.error?.message ||
          err?.message ||
          String(err)
      });
    }
  }

  return r;
};

export const instalarAvaliacaoGoogleSemEsperar = (companyId: number): void => {
  InstalarAvaliacaoGoogleService(companyId)
    .then(r =>
      logger.info(`[avaliacao-google] empresa ${companyId}: ${JSON.stringify(r)}`)
    )
    .catch(err => logger.error(`[avaliacao-google] empresa ${companyId}: ${err}`));
};

export default InstalarAvaliacaoGoogleService;
