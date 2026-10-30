import { inicioDaCampanha } from "./ritmoDaCampanha";

/**
 * Como o `ProcessCampaign` deve se comportar quando roda de novo para uma
 * campanha que JÁ TEM envios criados.
 *
 * ## O caso que obrigou isto a existir (Salve meu Cell, 2026-10-29)
 *
 * A campanha 11 começou às 15:55 UTC e estava criando os envios a 300 por
 * minuto quando um deploy matou o backend às 15:59:27, com 1.350 dos 6.189
 * contatos preparados. O Bull marcou o job como travado e o container novo
 * o rodou DE NOVO, do zero:
 *
 * 1. `materializarPublico` apaga os itens da lista antes de recriar;
 * 2. a FK de `CampaignShipping.contactId` é `ON DELETE SET NULL`, então os
 *    1.350 envios já criados ficaram sem contato;
 * 3. a deduplicação do preparo casa por `(campanha, contactId, canal)` — com
 *    o contato nulo, nenhuma linha antiga casou, e nasceram 6.189 novas;
 * 4. os 1.350 jobs de disparo antigos continuaram no Redis e saíram na hora
 *    marcada: **1.350 clientes receberam o template duas vezes**, com cinco
 *    minutos de diferença (a mesma posição nas duas levas).
 *
 * A primeira rede é esta: campanha com envio criado é uma campanha EM
 * ANDAMENTO que foi interrompida, e retomar é continuar de onde parou — não
 * refazer o público e não recomeçar da posição zero.
 *
 * Vale igual para o "Reiniciar" da tela (`RestartService`), que reenfileira
 * o `ProcessCampaign` da mesma forma e produziria o mesmo estrago numa
 * campanha de público `contacts`.
 */
export interface EstadoDoProcessamento {
  /** Quantos `CampaignShipping` a campanha já tem, em qualquer situação. */
  enviosJaCriados: number;
  /** `createdAt` do envio mais antigo; nulo quando não há nenhum. */
  primeiroEnvioEm: Date | string | number | null | undefined;
  scheduledAt: Date | string | null | undefined;
  agora: number;
  /** O tamanho do lote de enfileiramento (`CAMPAIGN_BATCH_SIZE`). */
  tamanhoDoLote: number;
}

export interface PlanoDeProcessamento {
  /** Verdadeiro quando é uma retomada, e não a primeira rodada. */
  retomada: boolean;
  /** Se o público pode ser (re)materializado. Nunca numa retomada. */
  materializar: boolean;
  /** A posição da lista por onde o enfileiramento recomeça. */
  offset: number;
  /** O instante de partida que o ritmo usa para calcular cada posição. */
  inicio: number;
}

const instante = (valor: EstadoDoProcessamento["primeiroEnvioEm"]): number => {
  if (valor === null || valor === undefined) return NaN;
  return new Date(valor as any).getTime();
};

export const planoDeProcessamento = (
  estado: EstadoDoProcessamento
): PlanoDeProcessamento => {
  const retomada = estado.enviosJaCriados > 0;
  const partidaNormal = inicioDaCampanha(estado.scheduledAt, estado.agora);

  if (!retomada) {
    return { retomada: false, materializar: true, offset: 0, inicio: partidaNormal };
  }

  /*
   * O offset volta UM LOTE antes do que já foi preparado, e não exatamente
   * nele: o preparo roda atrás do enfileiramento, então "quantos envios
   * existem" é menor ou igual a "quantos contatos já entraram na fila". A
   * sobreposição é inofensiva — o preparo reconhece o envio que já existe e
   * não cria outro nem enfileira um segundo disparo —, e sem ela um contato
   * poderia ficar de fora.
   */
  const lote = Math.max(1, Math.floor(estado.tamanhoDoLote) || 1);
  const offset = Math.max(0, estado.enviosJaCriados - lote);

  /*
   * A partida é a ORIGINAL, não "agora". `inicioDaCampanha` devolve o
   * relógio atual quando a hora marcada já passou — certo na primeira
   * rodada, errado na retomada: cada posição seria recalculada a partir do
   * reinício e o ritmo da campanha pularia para frente o tempo que o
   * backend ficou fora. O envio mais antigo foi criado segundos depois da
   * partida real, e é a melhor testemunha dela que o banco guarda.
   */
  const primeiro = instante(estado.primeiroEnvioEm);
  const inicio = Number.isFinite(primeiro)
    ? Math.min(primeiro, partidaNormal)
    : partidaNormal;

  return { retomada: true, materializar: false, offset, inicio };
};

/**
 * Estados do Bull em que um job ainda vai rodar (ou está rodando).
 *
 * É o que impede o preparo repetido de enfileirar um SEGUNDO disparo para um
 * envio cujo disparo original continua na fila: `completed` e `failed` já
 * aconteceram, e um job que o `getJob` não acha (removido ao completar) é
 * tratado por quem chama como ausente.
 */
export const jobAindaVaiRodar = (estado: string | null | undefined): boolean =>
  ["delayed", "waiting", "active", "paused", "prioritized", "waiting-children"].includes(
    String(estado ?? "")
  );
