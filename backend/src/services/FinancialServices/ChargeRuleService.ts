import AppError from "../../errors/AppError";
import ChargeRuleStep from "../../models/ChargeRuleStep";
import Setting from "../../models/Setting";
import sequelize from "../../database";
import {
  avisosDasEtapas,
  CHAVE_MAX_ATRASO,
  CHAVE_REGUA_LIGADA,
  CHAVE_TETO_POR_RODADA,
  EtapaDaRegua,
  ETAPAS_SUGERIDAS,
  MAX_DIAS_DE_ATRASO_PADRAO,
  TETO_PADRAO_POR_RODADA,
  validarEtapas
} from "../../helpers/reguaDeCobranca";
import { logger } from "../../utils/logger";

/**
 * A régua de cobrança de uma empresa: as etapas e os três ajustes.
 *
 * As regras de decisão moram no `helpers/reguaDeCobranca`; aqui fica só o que
 * fala com banco. É a mesma separação do `planejarSincronizacao`, e ela existe
 * porque a parte cara de errar é a decisão, e ela precisa ser testável sem
 * subir o Sequelize.
 */

export interface ReguaCompleta {
  ligada: boolean;
  tetoPorRodada: number;
  maxDiasDeAtraso: number;
  etapas: ChargeRuleStep[];
  /** Não bloqueiam a gravação; a tela os mostra em laranja. Ver o helper. */
  avisos: string[];
}

const lerSetting = async (
  companyId: number,
  key: string
): Promise<string | null> => {
  const s = await Setting.findOne({ where: { companyId, key } });
  return s?.value ?? null;
};

const gravarSetting = async (
  companyId: number,
  key: string,
  value: string
): Promise<void> => {
  const [setting] = await Setting.findOrCreate({
    where: { companyId, key },
    defaults: { companyId, key, value } as any
  });

  if (setting.value !== value) await setting.update({ value });
};

/**
 * A régua está ligada?
 *
 * **Ausente = DESLIGADA**, e isso é o oposto do `assignmentAlert` e do
 * `closeReasonRequired`, que nascem ligados. A diferença é o que acontece no
 * deploy: aqueles mostram um aviso a mais na tela, este **manda mensagem para
 * o cliente da loja e gasta dinheiro dela**. Ligar cobrança automática em 31
 * empresas por efeito de um deploy é exatamente a surpresa cara que este
 * projeto evita em toda parte.
 */
export const reguaLigada = async (companyId: number): Promise<boolean> =>
  (await lerSetting(companyId, CHAVE_REGUA_LIGADA)) === "enabled";

const inteiroEntre = (
  bruto: string | number | null | undefined,
  padrao: number,
  min: number,
  max: number
): number => {
  const n = Number(bruto);
  if (!Number.isInteger(n) || n < min || n > max) return padrao;
  return n;
};

export const tetoPorRodada = async (companyId: number): Promise<number> =>
  inteiroEntre(
    await lerSetting(companyId, CHAVE_TETO_POR_RODADA),
    TETO_PADRAO_POR_RODADA,
    1,
    500
  );

export const maxDiasDeAtraso = async (companyId: number): Promise<number> =>
  inteiroEntre(
    await lerSetting(companyId, CHAVE_MAX_ATRASO),
    MAX_DIAS_DE_ATRASO_PADRAO,
    1,
    3650
  );

/**
 * As etapas ATIVAS, para o job.
 *
 * Ordenadas por `offsetDays` só para o log sair legível; quem decide qual vale
 * é o `etapaAplicavel`, que ordena de novo pelo próprio critério — depender da
 * ordem do banco faria a decisão mudar com um `ORDER BY` alterado.
 */
export const etapasAtivas = async (
  companyId: number
): Promise<ChargeRuleStep[]> =>
  ChargeRuleStep.findAll({
    where: { companyId, active: true },
    order: [["offsetDays", "ASC"]]
  });

export const mostrar = async (companyId: number): Promise<ReguaCompleta> => {
  const etapas = await ChargeRuleStep.findAll({
    where: { companyId },
    order: [["offsetDays", "ASC"]]
  });

  return {
    ligada: await reguaLigada(companyId),
    tetoPorRodada: await tetoPorRodada(companyId),
    maxDiasDeAtraso: await maxDiasDeAtraso(companyId),
    etapas,
    avisos: avisosDasEtapas(etapas as unknown as EtapaDaRegua[])
  };
};

/**
 * Grava a régua INTEIRA, numa transação.
 *
 * A tela sabe dizer o estado final e só isso; reconciliar linha a linha
 * obrigaria a tratar "sumiu da lista" como remoção — o mesmo trabalho com mais
 * formas de errar. Mesma decisão do `AutomationWebhooks`.
 *
 * **Valida tudo ANTES de apagar.** Um erro de digitação na terceira etapa não
 * pode zerar a régua da empresa: sem a transação, uma falha depois do
 * `destroy` deixaria a loja **sem cobrança automática nenhuma**, e ninguém
 * ligaria uma coisa à outra.
 */
export const salvarEtapas = async ({
  companyId,
  etapas
}: {
  companyId: number;
  etapas: EtapaDaRegua[];
}): Promise<ReguaCompleta> => {
  const lista = Array.isArray(etapas) ? etapas : [];

  const erros = validarEtapas(lista);

  if (erros.length) throw new AppError(erros.join(" "), 400);

  /*
   * Teto de 10 etapas. Não é escala: são dez cobranças para o mesmo título, e
   * a partir de umas quatro a régua deixa de ser cobrança e vira perseguição —
   * com o custo de conversa iniciada em cada uma.
   */
  if (lista.length > 10) {
    throw new AppError(
      "Uma régua com mais de 10 etapas manda cobrança demais para o mesmo cliente.",
      400
    );
  }

  await sequelize.transaction(async t => {
    await ChargeRuleStep.destroy({ where: { companyId }, transaction: t });

    for (const etapa of lista) {
      await ChargeRuleStep.create(
        {
          companyId,
          name: String(etapa.name).trim(),
          offsetDays: Number(etapa.offsetDays),
          active: etapa.active !== false,
          channels: {
            email: Boolean(etapa.channels?.email),
            whatsapp: Boolean(etapa.channels?.whatsapp),
            sms: Boolean(etapa.channels?.sms)
          },
          cascade: etapa.cascade !== false,
          message: String(etapa.message || "").trim() || null,
          templateName: String(etapa.templateName || "").trim() || null,
          templateLanguage: etapa.templateLanguage || "pt_BR"
        } as any,
        { transaction: t }
      );
    }
  });

  logger.info(
    `[regua] empresa ${companyId} gravou ${lista.length} etapa(s) de cobranca`
  );

  return mostrar(companyId);
};

/**
 * O botão "Usar régua sugerida".
 *
 * **Acrescenta, nunca apaga** — pula a etapa cujo prazo já existe. Aplicar
 * duas vezes não duplica, e quem tem meia régua completa o resto num clique. É
 * a mesma decisão do `ApplyKanbanTemplateService`, e pelo mesmo motivo: apagar
 * uma etapa que a loja configurou não é efeito aceitável para um botão de
 * ganhar tempo.
 *
 * A resposta diz `criadas` E `puladas`: um "régua aplicada!" depois de não
 * criar nada — porque tudo já existia — leria como sucesso e deixaria a pessoa
 * procurando o que mudou.
 */
export const aplicarSugerida = async (
  companyId: number
): Promise<{ criadas: number; puladas: number; regua: ReguaCompleta }> => {
  const existentes = await ChargeRuleStep.findAll({
    where: { companyId },
    attributes: ["offsetDays"]
  });

  const ocupados = new Set(existentes.map(e => e.offsetDays));

  let criadas = 0;
  let puladas = 0;

  for (const etapa of ETAPAS_SUGERIDAS) {
    if (ocupados.has(etapa.offsetDays)) {
      puladas += 1;
      continue;
    }

    await ChargeRuleStep.create({
      companyId,
      name: etapa.name,
      offsetDays: etapa.offsetDays,
      active: true,
      channels: etapa.channels,
      cascade: etapa.cascade !== false,
      templateLanguage: "pt_BR"
    } as any);

    criadas += 1;
  }

  return { criadas, puladas, regua: await mostrar(companyId) };
};

export const salvarAjustes = async ({
  companyId,
  ligada,
  tetoPorRodada: teto,
  maxDiasDeAtraso: maxAtraso
}: {
  companyId: number;
  ligada?: boolean;
  tetoPorRodada?: number;
  maxDiasDeAtraso?: number;
}): Promise<ReguaCompleta> => {
  if (ligada !== undefined) {
    /*
     * Ligar com a régua vazia não faria nada e pareceria defeito: a loja
     * ligaria o interruptor, esperaria as cobranças e não veria nenhuma, sem
     * nada na tela explicando. Mesma régua da exigência de motivo de
     * finalização, que só passa a valer quando existe motivo cadastrado.
     */
    if (ligada) {
      const ativas = await etapasAtivas(companyId);

      if (!ativas.length) {
        throw new AppError(
          "Monte ao menos uma etapa antes de ligar a régua de cobrança.",
          400
        );
      }
    }

    await gravarSetting(
      companyId,
      CHAVE_REGUA_LIGADA,
      ligada ? "enabled" : "disabled"
    );

    logger.info(
      `[regua] empresa ${companyId} ${ligada ? "LIGOU" : "desligou"} a cobranca automatica`
    );
  }

  if (teto !== undefined) {
    await gravarSetting(companyId, CHAVE_TETO_POR_RODADA, String(Number(teto)));
  }

  if (maxAtraso !== undefined) {
    await gravarSetting(
      companyId,
      CHAVE_MAX_ATRASO,
      String(Number(maxAtraso))
    );
  }

  return mostrar(companyId);
};
