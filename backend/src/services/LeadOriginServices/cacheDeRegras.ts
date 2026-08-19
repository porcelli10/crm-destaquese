import LeadOriginRule from "../../models/LeadOriginRule";

/**
 * As regras confirmadas de cada empresa, em memória.
 *
 * O caminho ao vivo roda em TODA mensagem recebida. Sem cache, cada uma
 * custaria uma consulta para quase sempre não achar nada — na empresa 9 são
 * dezenas de milhares por mês, e o marcador aparece em ~32 por semana.
 *
 * Módulo e não contexto, pelo mesmo motivo do `ultimoQuadro` do Kanban: é
 * cache, ninguém precisa reagir a ele.
 *
 * **É por processo.** Com mais de uma réplica do backend, uma regra recém
 * confirmada pode levar até `VALIDADE_MS` para valer nas outras — e isso é
 * inofensivo aqui: o backfill da confirmação já atribui a origem aos
 * atendimentos existentes, e os que chegarem nesse intervalo entram na próxima
 * vez que alguém confirmar ou rodar o backfill. Um cache distribuído no Redis
 * seria infraestrutura para resolver um atraso de um minuto em algo que se
 * recalcula sozinho.
 */

const VALIDADE_MS = 60_000;

interface Entrada {
  em: number;
  porMarcador: Map<string, LeadOriginRule>;
}

const cache = new Map<number, Entrada>();

export const regrasDaEmpresa = async (
  companyId: number
): Promise<Map<string, LeadOriginRule>> => {
  const agora = Date.now();
  const guardado = cache.get(companyId);
  if (guardado && agora - guardado.em < VALIDADE_MS) return guardado.porMarcador;

  // Só as confirmadas. A regra "ignorada" existe para a frase não voltar à
  // lista de sugestões — ela não deve atribuir origem nenhuma.
  const regras = await LeadOriginRule.findAll({
    where: { companyId, status: "confirmada" }
  });

  const porMarcador = new Map<string, LeadOriginRule>();
  regras.forEach(r => porMarcador.set(r.marcador, r));

  cache.set(companyId, { em: agora, porMarcador });
  return porMarcador;
};

/**
 * Chamado ao gravar uma regra, para quem confirmou ver o efeito no ato em vez
 * de esperar o minuto do cache — o tipo de espera que faz a pessoa clicar de
 * novo achando que não pegou.
 */
export const esquecerRegrasDaEmpresa = (companyId: number): void => {
  cache.delete(companyId);
};
