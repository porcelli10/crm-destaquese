import { Op, literal } from "sequelize";

import Product from "../../models/Product";
import { logger } from "../../utils/logger";
import ConsultarOutrasUnidadesService from "./ConsultarOutrasUnidadesService";
import { buscarIntegracao } from "./StockIntegrationService";

/*
 * Preenche o saldo das outras unidades do catálogo INTEIRO, em ritmo lento.
 *
 * ## Por que existe, se já há a consulta sob demanda
 *
 * Para o número aparecer na tela **sem ninguém clicar**, ele precisa já estar
 * na coluna quando a tela carrega. A consulta sob demanda resolve a pergunta
 * do cliente ("tem essa peça?"), mas não popula a lista: quem abre o Estoque
 * veria travessão em 5.062 linhas.
 *
 * ## O ritmo não é escolha de estilo — é o teto da API
 *
 * O Minha Loja Conectada aceita **60 chamadas por minuto** (`x-ratelimit-limit:
 * 60`, medido), contando listagem e detalhe juntos, e o saldo por unidade só
 * existe no detalhe: **uma chamada por produto**. Rodar sem freio devolve 429 e
 * derruba de quebra a sincronização do saldo local, que usa o mesmo token.
 *
 * Daí `PAUSA_ENTRE_CHAMADAS = 1200ms`. O ritmo REAL medido em produção é de
 * **33 produtos por minuto**, não 50: a pausa soma com a latência da chamada
 * (~0,6s) e a gravação. Sobra folga de quase metade da cota para a
 * sincronização do saldo local, que usa o mesmo token — e é por isso que a
 * pausa não foi encurtada.
 *
 * Os 5.062 produtos da Tupã levam ~2h30, e é por isso que isto é **job de
 * madrugada**, não algo que roda quando alguém abre a tela.
 *
 * ## Quem está mais velho vai primeiro
 *
 * A ordem é `stockOtherUnitsAt` ascendente com nulos na frente: produto nunca
 * consultado antes de produto consultado ontem. Assim uma rodada interrompida
 * (deploy, queda) não recomeça do zero — a seguinte continua de onde a fila
 * parou, sem precisar guardar posição em lugar nenhum.
 */

/** 50 chamadas por minuto, com 10 de folga para o resto do sistema. */
export const PAUSA_ENTRE_CHAMADAS = 1200;

/**
 * Depois de tantas falhas seguidas, desiste da rodada.
 *
 * Falha isolada é peça que não existe lá. Cinco em sequência é outra coisa —
 * cota estourada, token revogado ou sistema fora — e insistir 5.000 vezes só
 * enche o log e a fila de erro de alguém.
 */
const FALHAS_SEGUIDAS_PARA_DESISTIR = 5;

/** Idade a partir da qual vale reconsultar, na rodada diária. */
const VALIDADE_PADRAO_EM_HORAS = 20;

const esperar = (ms: number): Promise<void> =>
  new Promise(resolve => setTimeout(resolve, ms));

/*
 * Uma rodada por empresa, no máximo. Duas em paralelo dobrariam o ritmo e
 * estourariam justamente o teto que a pausa existe para respeitar — e o
 * segundo clique no botão da tela é o jeito mais fácil de isso acontecer.
 */
const emAndamento = new Set<number>();

export const estaEmAndamento = (companyId: number): boolean =>
  emAndamento.has(companyId);

export interface ProgressoDasOutrasUnidades {
  /** Produtos que podem ter saldo em outra unidade (peça, ativo, com código). */
  total: number;
  /** Quantos já foram consultados alguma vez. */
  preenchidos: number;
  emAndamento: boolean;
}

const ondeContam = (companyId: number) => ({
  companyId,
  active: true,
  type: { [Op.ne]: "servico" },
  sku: { [Op.ne]: null } as any
});

export const progressoDasOutrasUnidades = async (
  companyId: number
): Promise<ProgressoDasOutrasUnidades> => {
  const total = await Product.count({ where: ondeContam(companyId) });
  const preenchidos = await Product.count({
    where: {
      ...ondeContam(companyId),
      stockOtherUnitsAt: { [Op.ne]: null } as any
    }
  });

  return { total, preenchidos, emAndamento: emAndamento.has(companyId) };
};

export interface ResumoDoPreenchimento {
  consultados: number;
  falhas: number;
  pulados: number;
  /** Interrompida por falha em sequência. */
  desistiu: boolean;
}

interface Request {
  companyId: number;
  /** Teto de produtos nesta rodada. */
  limite?: number;
  validadeEmHoras?: number;
  /**
   * Pausa entre chamadas. Existe para o teste não esperar 1,2s por produto —
   * o job usa o padrão, que é o que respeita o teto da API.
   */
  pausaMs?: number;
}

const PreencherOutrasUnidadesService = async ({
  companyId,
  limite = 10000,
  validadeEmHoras = VALIDADE_PADRAO_EM_HORAS,
  pausaMs = PAUSA_ENTRE_CHAMADAS
}: Request): Promise<ResumoDoPreenchimento> => {
  const resumo: ResumoDoPreenchimento = {
    consultados: 0,
    falhas: 0,
    pulados: 0,
    desistiu: false
  };

  const integracao = await buscarIntegracao(companyId);

  if (!integracao || !integracao.active || !integracao.token) {
    return resumo;
  }

  if (emAndamento.has(companyId)) {
    logger.info(`[MLC] outras unidades da empresa ${companyId} já em andamento`);
    return resumo;
  }

  emAndamento.add(companyId);

  try {
    const limiteDeIdade = new Date(Date.now() - validadeEmHoras * 3600 * 1000);

    const produtos = await Product.findAll({
      where: {
        ...ondeContam(companyId),
        [Op.or]: [
          { stockOtherUnitsAt: null } as any,
          { stockOtherUnitsAt: { [Op.lt]: limiteDeIdade } }
        ]
      },
      // Nulos primeiro: quem nunca foi consultado é quem a tela mostra vazio.
      order: literal('"stockOtherUnitsAt" ASC NULLS FIRST'),
      limit: limite
    });

    logger.info(
      `[MLC] outras unidades: ${produtos.length} produtos na fila da empresa ${companyId}`
    );

    let seguidas = 0;

    for (const produto of produtos) {
      // eslint-disable-next-line no-await-in-loop
      const r = await ConsultarOutrasUnidadesService({
        companyId,
        product: produto,
        // A idade já foi filtrada na consulta acima; o cache de 120s aqui só
        // faria a rodada pular o que ela mesma acabou de enfileirar.
        forcar: true
      });

      if (r.consultado) {
        resumo.consultados += 1;
        seguidas = 0;
      } else if (r.motivo === "falhou") {
        resumo.falhas += 1;
        seguidas += 1;
      } else {
        resumo.pulados += 1;
        seguidas = 0;
      }

      if (seguidas >= FALHAS_SEGUIDAS_PARA_DESISTIR) {
        resumo.desistiu = true;
        logger.warn(
          `[MLC] outras unidades: ${seguidas} falhas seguidas na empresa ${companyId} — parando`
        );
        break;
      }

      // eslint-disable-next-line no-await-in-loop
      await esperar(pausaMs);
    }
  } finally {
    // No `finally` de propósito: sem isto, uma exceção deixaria a empresa
    // marcada para sempre e o botão nunca voltaria a funcionar.
    emAndamento.delete(companyId);
  }

  logger.info(
    `[MLC] outras unidades da empresa ${companyId}: ${resumo.consultados} consultados, ` +
      `${resumo.pulados} pulados, ${resumo.falhas} falhas`
  );

  return resumo;
};

export default PreencherOutrasUnidadesService;
