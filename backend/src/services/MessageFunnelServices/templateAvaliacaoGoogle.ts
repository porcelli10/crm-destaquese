import Company from "../../models/Company";
import { acharModelo } from "../KanbanServices/kanbanTemplates";
import { normalizarUrlDeAvaliacao } from "../../helpers/avaliacaoDoGoogle";
import { TemplateDoModelo } from "./modeloReagendamento";

/**
 * O link de avaliação do Google do cadastro da empresa (2026-12-04), já
 * normalizado. `null` = não configurado (ou não deu para ler).
 */
export const linkGoogleDaEmpresa = async (
  companyId: number
): Promise<string | null> => {
  // Nunca lança: falhar ao ler o cadastro vale como "sem link".
  try {
    const empresa = await Company.findByPk(companyId, {
      attributes: ["id", "googleReviewUrl"]
    });
    return normalizarUrlDeAvaliacao(empresa?.googleReviewUrl);
  } catch {
    return null;
  }
};

/**
 * O `avaliacao_google` que nasce com a conexão oficial, com o link do
 * cadastro da empresa escrito no texto.
 *
 * O texto é o MESMO do modelo de Kanban "Assistência técnica"
 * (`kanbanTemplates.ts`) — lido de lá, para não haver duas versões. É o
 * template da automação da coluna "Fechado". Sem link, `null`: o template
 * não é criado, porque iria para a Meta sem destino.
 */
export const templateAvaliacaoGoogle = (
  link: string | null
): TemplateDoModelo | null => {
  if (!link) return null;
  const meta = acharModelo("assistencia-tecnica")?.metaTemplates?.find(
    t => t.name === "avaliacao_google"
  );
  if (!meta) return null;

  const componentes: any[] = [
    { type: "BODY", text: meta.body.split("{{linkGoogle}}").join(link) }
  ];
  if (meta.buttons?.length) {
    componentes.push({
      type: "BUTTONS",
      buttons: meta.buttons.map(text => ({ type: "QUICK_REPLY", text }))
    });
  }

  return { name: meta.name, category: meta.category, components: componentes };
};
