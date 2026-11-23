import { semAcento } from "./buscaSemAcento";

/**
 * Qual coluna do funil é "Serviço finalizado" — para onde a O.S. concluída
 * leva o card (2026-11-23).
 *
 * Por NOME, como a aba Suporte e a coluna "Agendado": não existe papel de
 * coluna que diga "o serviço terminou". Medido em 2026-11-23: 64 colunas assim
 * em 60 empresas, 58 delas chamadas exatamente "Serviço finalizado" (o nome do
 * modelo "Assistência técnica").
 *
 * Duas passadas, nesta ordem:
 *
 * 1. o nome EXATO "serviço finalizado" (sem acento, sem maiúscula, sem espaço
 *    nas pontas) — é o que decide no Rei do Celular (87), que tem também
 *    "Finalizado Presencial";
 * 2. senão, UMA coluna que fale de "finalizad" — "5 - FINALIZADO",
 *    "FINALIZADOS". Duas ou mais é ambíguo e não escolhe nenhuma: a empresa 54
 *    tem uma por unidade, e mandar o card para a unidade errada é pior do que
 *    deixá-lo onde está.
 *
 * Fica de fora o que não é fim de serviço: papel "perdido", e "compra
 * finalizada" (coluna de compra, não de conserto).
 */
export interface ColunaCandidata {
  id: number;
  name: string;
  papel?: string | null;
}

const NOME_EXATO = "servico finalizado";

export const escolherColunaDeServicoFinalizado = <T extends ColunaCandidata>(
  colunas: T[]
): T | null => {
  const validas = (colunas || []).filter(c => c && c.papel !== "lost");
  const nome = (c: T) => semAcento(String(c.name || "")).trim().replace(/\s+/g, " ");

  const exata = validas.filter(c => nome(c) === NOME_EXATO);
  if (exata.length === 1) return exata[0];
  if (exata.length > 1) return null;

  const parecidas = validas.filter(
    c => /finalizad/.test(nome(c)) && !/compra/.test(nome(c))
  );
  return parecidas.length === 1 ? parecidas[0] : null;
};

/**
 * O card está em "Fechado"? Então a O.S. concluída o deixa lá (decisão do
 * Fabio, 2026-11-23): "Fechado" é o passo DEPOIS de "Serviço finalizado" — o
 * cliente já retirou e pagou —, e voltar o card desfaria isso.
 *
 * É "Fechado" a coluna marcada como fechamento no funil (`closedTagId`), ou
 * uma cujo nome diz "fechad" sem negar ("Fechado sem venda" não é). Outras
 * colunas de venda ("Concluído", papel 'closed' sem esse nome) não seguram o
 * card: ele vai para "Serviço finalizado", que também conta como venda.
 */
export const cardFicaEmFechado = (
  coluna: { id: number; name: string } | null,
  closedTagId: number | null,
  servicoFinalizadoId: number
): boolean => {
  if (!coluna || coluna.id === servicoFinalizadoId) return false;
  if (closedTagId && coluna.id === closedTagId) return true;
  const nome = semAcento(String(coluna.name || ""));
  return /fechad/.test(nome) && !/(nao|sem |perd|cancel|desist)/.test(nome);
};
