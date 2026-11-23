import * as Yup from "yup";

import AppError from "../../errors/AppError";
import { ehEtiquetaDeSuporte } from "../../helpers/etiquetaDeSuporte";
import { toPapelDeColuna, papelPadraoPeloNome } from "../../helpers/papelDaColuna";
import Tag from "../../models/Tag";
import ShowService from "./ShowService";

interface TagData {
  id?: number;
  name?: string;
  color?: string;
  kanban?: number;
  /** Mover a coluna para outro funil. */
  pipelineId?: number | null;
  /** Card nesta coluna não despausa o agente de IA — só ao sair dela. */
  manterAgentePausado?: boolean | string | number;
  /** Papel da coluna para os relatórios; "" ou null limpa. Ver helpers/papelDaColuna. */
  papel?: string | null;
}

/** Verdadeiro só para os valores que uma pessoa escreveria como "sim". */
const ehVerdadeiro = (valor: any): boolean =>
  valor === true || valor === 1 || valor === "true" || valor === "1";

interface Request {
  tagData: TagData;
  id: string | number;
  companyId?: number;
}

const UpdateUserService = async ({
  tagData,
  id,
  companyId
}: Request): Promise<Tag | undefined> => {
  const tag = await ShowService(id, companyId);

  const schema = Yup.object().shape({
    name: Yup.string().min(3)
  });

  const { name, color, pipelineId, manterAgentePausado, papel } = tagData;
  let { kanban } = tagData;

  // A etiqueta "Suporte" é a fila da aba Suporte (2026-10-17): não vira coluna
  // nem troca de nome — a aba e o agente a acham pelo nome.
  if (ehEtiquetaDeSuporte(tag.name)) {
    if (name !== undefined && !ehEtiquetaDeSuporte(name)) {
      throw new AppError("ERR_SUPPORT_TAG_LOCKED", 400);
    }
    kanban = 0;
  } else if (ehEtiquetaDeSuporte(name)) {
    kanban = 0;
  }

  // Lista fechada: o valor entra em SQL de relatório por interpolação.
  if (papel !== undefined && papel !== null && String(papel) !== "" && !toPapelDeColuna(papel)) {
    throw new AppError("ERR_INVALID_PAPEL");
  }

  try {
    await schema.validate({ name });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  await tag.update({
    name,
    color,
    kanban,
    // `undefined` não mexe no funil da coluna — é o que faz a tela antiga de
    // etiquetas, que não conhece funil, continuar salvando sem desmontar o
    // quadro de quem já tinha um.
    ...(pipelineId === undefined ? {} : { pipelineId }),
    /*
     * Mesma regra, e aqui ela é mais necessária: a tela de Etiquetas e o
     * seletor de etapa também salvam por esta rota e não conhecem este campo.
     * Sem a guarda, qualquer edição de nome ou cor destravaria a coluna em
     * silêncio, e o agente voltaria a falar num funil de atendimento humano.
     *
     * A conversão é por lista de valores VERDADEIROS, não `Boolean(...)`: o
     * corpo vem de JSON e `Boolean("false")` é `true` — um cliente que
     * mandasse a string travaria a coluna justamente ao tentar destravá-la.
     */
    ...(manterAgentePausado === undefined
      ? {}
      : { manterAgentePausado: ehVerdadeiro(manterAgentePausado) }),
    // `undefined` não mexe (telas antigas); "" ou null limpa.
    ...(papel === undefined ? {} : { papel: toPapelDeColuna(papel) }),
    // Renomear para "Fechado"/"Serviço finalizado" uma coluna SEM papel dá a
    // ela o papel de fechamento (23/11/2026). Papel já escolhido não é tocado,
    // e quem mandou `papel` explicitamente decide sozinho.
    ...(papel === undefined &&
    !(tag as any).papel &&
    Number(kanban ?? tag.kanban) === 1 &&
    papelPadraoPeloNome(name ?? tag.name)
      ? { papel: papelPadraoPeloNome(name ?? tag.name) }
      : {})
  } as any);

  await tag.reload();
  return tag;
};

export default UpdateUserService;
