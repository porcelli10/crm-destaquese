import {
  PROVIDER_MLC,
  PROVIDER_NEX,
  PROVIDER_SMARTPOS,
  PROVIDER_GESTAOCLICK,
  PROVIDER_VIRABC
} from "./StockIntegrationService";

/*
 * Qual origem sincroniza o catálogo de cada empresa, na rodada noturna.
 *
 * A regra mora aqui, e não dentro do `queues.ts`, porque aquele arquivo importa
 * o sistema inteiro — quem só precisa da decisão carregaria as filas, o Baileys
 * e os models junto, e ela deixaria de ser testável. Mesma extração que o
 * `numeroBrasileiro` sofreu ao sair do `FindContactByNumber`.
 *
 * ## As origens que sincronizam catálogo
 *
 * Nem toda linha de `StockIntegrations` é uma fonte de catálogo. O que estiver
 * fora desta lista simplesmente não entra na rodada — não é erro, é uma origem
 * que existe para outra coisa.
 */
export const ORIGENS_QUE_SINCRONIZAM = [
  PROVIDER_MLC,
  PROVIDER_NEX,
  PROVIDER_SMARTPOS,
  PROVIDER_GESTAOCLICK,
  PROVIDER_VIRABC
];

export interface IntegracaoParaPlanejar {
  companyId: number;
  provider: string;
}

export interface PlanoDeSincronizacao<T extends IntegracaoParaPlanejar> {
  /** Uma por empresa, e só onde não há dúvida de quem manda no saldo. */
  sincronizar: T[];
  /** Empresa com mais de uma origem ativa: ninguém sincroniza, e o log avisa. */
  ambiguas: { companyId: number; providers: string[] }[];
}

/**
 * Decide o que a rodada noturna vai sincronizar.
 *
 * Duas coisas que o laço ingênuo (uma chamada por LINHA) errava, e as duas
 * foram medidas no log das 02:00 de 2026-08-28:
 *
 * 1. **A origem decide o serviço.** Chamar o do Minha Loja Conectada para uma
 *    linha do Nex deixava a empresa 28 sem sincronização nenhuma — a dor que o
 *    job veio resolver — e enchia o log de "Conecte o Minha Loja Conectada".
 * 2. **Uma sincronização por EMPRESA.** O índice único é `(companyId,
 *    provider)`, então a mesma empresa pode ter duas origens ativas. Rodar as
 *    duas é dois sistemas escrevendo o mesmo saldo, com a última vencendo: o
 *    conflito que o CLAUDE.md já descreve entre a sincronização e a baixa por
 *    O.S., e que aparece como "o saldo muda sozinho".
 *
 * A ambiguidade é **recusada em voz alta**, nunca resolvida por precedência.
 * Escolher uma calada faria a empresa trocar de fonte de estoque sem ninguém
 * pedir, e o sintoma seria o catálogo mudando de madrugada.
 *
 * A ordem de saída é estável (por `companyId`): sem isso, a ordem da rodada
 * dependeria da ordem que o banco devolveu, e um log de madrugada só é
 * comparável com o da véspera se as empresas aparecerem na mesma sequência.
 */
export const planejarSincronizacao = <T extends IntegracaoParaPlanejar>(
  integracoes: T[]
): PlanoDeSincronizacao<T> => {
  const porEmpresa = new Map<number, T[]>();

  for (const integracao of integracoes) {
    if (!ORIGENS_QUE_SINCRONIZAM.includes(integracao.provider)) continue;

    const daEmpresa = porEmpresa.get(integracao.companyId) || [];
    daEmpresa.push(integracao);
    porEmpresa.set(integracao.companyId, daEmpresa);
  }

  const sincronizar: T[] = [];
  const ambiguas: { companyId: number; providers: string[] }[] = [];

  const empresas = [...porEmpresa.keys()].sort((a, b) => a - b);

  for (const companyId of empresas) {
    const origens = porEmpresa.get(companyId) as T[];

    if (origens.length > 1) {
      ambiguas.push({
        companyId,
        providers: origens.map(o => o.provider).sort()
      });
      continue;
    }

    sincronizar.push(origens[0]);
  }

  return { sincronizar, ambiguas };
};
