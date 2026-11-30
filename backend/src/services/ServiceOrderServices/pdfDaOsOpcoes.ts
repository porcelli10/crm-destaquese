import Setting from "../../models/Setting";
import { ShowLembretesService } from "./lembretesDaOs";

/*
 * Opções do PDF da O.S. por empresa (2026-11-30, pedido da Rapha Tech, item
 * A16 do documento do fluxo).
 *
 * `osPdfFolhaUnica` = "true" troca o PDF pela FOLHA ÚNICA A4: o documento de
 * entrada que o cliente assina no balcão (dados, equipamento, acessórios,
 * estado na entrada, defeito, prazos, termos, código de barras do número,
 * assinatura e o quadro "Conferido por" da retirada), sempre numa página só.
 * Sem a linha — o padrão — nada muda para as outras empresas: segue o PDF
 * completo de sempre, com fotos e quebra de página.
 */
export const CHAVE_FOLHA_UNICA = "osPdfFolhaUnica";

export interface OpcoesDoPdfDaOs {
  folhaUnica: boolean;
  /**
   * Dias do abandono quando a régua de lembretes tem o abandono LIGADO (o PDF
   * imprime a cláusula de retirada); null quando desligado. Só leitura aqui:
   * quem muda é a tela de Avisos.
   */
  abandonoDias: number | null;
}

export const folhaUnicaLigada = async (companyId: number): Promise<boolean> => {
  const setting = await Setting.findOne({ where: { companyId, key: CHAVE_FOLHA_UNICA } });
  return setting?.value === "true";
};

/** Dias do abandono para a cláusula do PDF, ou null se a régua não o usa. */
export const diasDoAbandonoParaPdf = async (companyId: number): Promise<number | null> => {
  const config = await ShowLembretesService(companyId);
  return config.abandono?.enabled ? config.abandono.dias : null;
};

export const opcoesDoPdfDaOs = async (companyId: number): Promise<OpcoesDoPdfDaOs> => ({
  folhaUnica: await folhaUnicaLigada(companyId),
  abandonoDias: await diasDoAbandonoParaPdf(companyId)
});

/**
 * Liga/desliga a folha única. Desligar APAGA a linha (o padrão é desligado):
 * não sobra "false" gravado em empresa que só experimentou a opção.
 */
export const salvarOpcoesDoPdfDaOs = async (
  companyId: number,
  { folhaUnica }: { folhaUnica?: unknown }
): Promise<OpcoesDoPdfDaOs> => {
  const ligar = folhaUnica === true || folhaUnica === "true";
  const setting = await Setting.findOne({ where: { companyId, key: CHAVE_FOLHA_UNICA } });

  if (ligar) {
    if (setting) await setting.update({ value: "true" });
    else await Setting.create({ companyId, key: CHAVE_FOLHA_UNICA, value: "true" } as any);
  } else if (setting) {
    await setting.destroy();
  }

  return opcoesDoPdfDaOs(companyId);
};

/**
 * A cláusula de retirada. Curta de propósito: a folha única não tem espaço, e
 * o termo de garantia da loja continua valendo inteiro ao lado dela.
 */
export const clausulaDeAbandono = (dias: number | null | undefined): string => {
  if (!dias || dias <= 0) return "";
  return (
    `Prazo de retirada: o equipamento não retirado em até ${dias} dias após o aviso de pronto ` +
    "será considerado abandonado."
  );
};
