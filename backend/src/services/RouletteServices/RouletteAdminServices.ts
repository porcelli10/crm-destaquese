import crypto from "crypto";
import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import { normalizarUrlDeAvaliacao } from "../../helpers/avaliacaoDoGoogle";
import sequelize from "../../database";
import Roulette from "../../models/Roulette";
import RoulettePrize from "../../models/RoulettePrize";
import RouletteSpin from "../../models/RouletteSpin";
import Tag from "../../models/Tag";
import Pipeline from "../../models/Pipeline";
import Whatsapp from "../../models/Whatsapp";
import { normalizarCodigoDeCupom } from "../../helpers/codigoDeCupom";

interface FatiaRecebida {
  id?: number;
  label: string;
  weight?: number;
  color?: string;
  stock?: number | null;
  isLose?: boolean;
  active?: boolean;
}

interface DadosDaRoleta {
  name?: string;
  title?: string;
  subtitle?: string | null;
  consentText?: string | null;
  whatsappMessage?: string | null;
  redeemPhone?: string | null;
  primaryColor?: string;
  requireEmail?: boolean;
  googleReviewEnabled?: boolean;
  googleReviewUrl?: string | null;
  googleReviewWaitSeconds?: number | null;
  cooldownHours?: number | null;
  couponValidityDays?: number | null;
  pipelineId?: number | null;
  tagId?: number | null;
  whatsappId?: number | null;
  active?: boolean;
  prizes?: FatiaRecebida[];
}

const INCLUDES = [
  { model: RoulettePrize, as: "prizes" },
  { model: Tag, as: "tag", attributes: ["id", "name", "color"] },
  { model: Whatsapp, as: "whatsapp", attributes: ["id", "name"] }
];

export const ListRoulettesService = async (
  companyId: number
): Promise<Roulette[]> =>
  Roulette.findAll({
    where: { companyId },
    include: INCLUDES,
    order: [["createdAt", "DESC"]]
  });

export const ShowRouletteService = async (
  id: number,
  companyId: number
): Promise<Roulette> => {
  // O `companyId` entra na BUSCA, nunca numa conferência depois: um id solto
  // devolveria a campanha de outro cliente do CRM.
  const roleta = await Roulette.findOne({
    where: { id, companyId },
    include: INCLUDES
  });

  if (!roleta) throw new AppError("ERR_ROULETTE_NOT_FOUND", 404);
  return roleta;
};

/**
 * As colunas e conexões escolhidas têm de ser DA EMPRESA.
 *
 * Sem isto, um `tagId` solto faria o lead da roleta nascer dentro do funil de
 * outro cliente do CRM — calado, e descoberto só quando alguém estranhasse um
 * card com nome desconhecido no quadro.
 */
const conferirVinculos = async (
  dados: DadosDaRoleta,
  companyId: number
): Promise<void> => {
  if (dados.pipelineId) {
    const funil = await Pipeline.findOne({
      where: { id: dados.pipelineId, companyId }
    });
    if (!funil) throw new AppError("ERR_ROULETTE_PIPELINE_INVALID", 400);
  }

  if (dados.tagId) {
    const tag = await Tag.findOne({
      where: { id: dados.tagId, companyId, kanban: 1 }
    });
    if (!tag) throw new AppError("ERR_ROULETTE_TAG_INVALID", 400);

    /*
     * A coluna tem de ser DO funil escolhido.
     *
     * Sem esta conferência os dois campos podem discordar, e a discordância é
     * silenciosa: quem manda no card é a coluna (`SetTicketKanbanColumnService`
     * carimba o funil dela), então o lead apareceria num quadro e o painel
     * diria outro. O admin só descobriria procurando o card no lugar errado.
     */
    if (dados.pipelineId && tag.pipelineId !== dados.pipelineId) {
      throw new AppError("ERR_ROULETTE_TAG_OTHER_PIPELINE", 400);
    }
  }

  if (dados.whatsappId) {
    const conexao = await Whatsapp.findOne({
      where: { id: dados.whatsappId, companyId }
    });
    if (!conexao) throw new AppError("ERR_ROULETTE_WHATSAPP_INVALID", 400);
  }
};

/**
 * Uma roleta precisa de pelo menos uma fatia que possa sair.
 *
 * Sem esta conferência a campanha sobe, o QR vai para o cartaz, e o primeiro
 * cliente que girar leva um erro na cara — no balcão, na frente da fila. Um
 * cartaz impresso não se corrige rápido.
 */
const conferirFatias = (fatias: FatiaRecebida[]): void => {
  const validas = fatias.filter(f => String(f.label || "").trim());
  if (validas.length < 2) throw new AppError("ERR_ROULETTE_MIN_PRIZES", 400);

  const podeSair = validas.some(
    f => !f.isLose && f.active !== false && (f.weight ?? 1) > 0
  );
  if (!podeSair) throw new AppError("ERR_ROULETTE_NO_WINNING_PRIZE", 400);
};

/**
 * O passo do Google só pode ficar ligado com um destino válido.
 *
 * A guarda é aqui e não só na tela: o `ShowPublicRouletteService` já se
 * protege ignorando o interruptor sem link, mas ali o admin não fica sabendo —
 * ele salva, vê o interruptor ligado no painel, e a página segue sem o passo
 * sem nada explicando. Recusar na gravação diz o que falta no momento em que
 * dá para corrigir.
 *
 * Recebe os valores **finais**, não o que veio na requisição. Na edição, ligar
 * o interruptor sem mandar link nenhum é o caso comum (a tela manda só o que
 * mudou) — e é exatamente o caso em que a roleta ficaria ligada apontando para
 * o vazio.
 */
/** Entre 0 e 10 min; fora disso é dedo escorregado, não intenção. */
const esperaDaAvaliacao = (valor: unknown, atual = 30): number => {
  const n = Number(valor);
  if (valor === null || valor === undefined || valor === "" || Number.isNaN(n)) {
    return atual;
  }
  return Math.min(600, Math.max(0, Math.round(n)));
};

const conferirAvaliacao = (ligado: boolean, url: string | null): void => {
  if (!ligado) return;
  if (!normalizarUrlDeAvaliacao(url)) {
    throw new AppError("ERR_ROULETTE_REVIEW_URL_INVALID", 400);
  }
};

export const CreateRouletteService = async (
  dados: DadosDaRoleta,
  companyId: number
): Promise<Roulette> => {
  const prizes = dados.prizes || [];
  conferirFatias(prizes);
  conferirAvaliacao(
    dados.googleReviewEnabled ?? false,
    dados.googleReviewUrl ?? null
  );
  await conferirVinculos(dados, companyId);

  const roleta = await Roulette.create({
    companyId,
    name: dados.name || "Roleta premiada",
    title: dados.title || "Gire e ganhe!",
    subtitle: dados.subtitle ?? null,
    consentText: dados.consentText ?? null,
    whatsappMessage: dados.whatsappMessage ?? null,
    redeemPhone: dados.redeemPhone ?? null,
    primaryColor: dados.primaryColor || "#682EE3",
    requireEmail: dados.requireEmail ?? true,
    googleReviewEnabled: dados.googleReviewEnabled ?? false,
    // Guardamos a forma NORMALIZADA: o admin cola "g.page/r/…/review" sem
    // esquema, e é o `href` pronto que a página pública precisa.
    googleReviewUrl: normalizarUrlDeAvaliacao(dados.googleReviewUrl),
    googleReviewWaitSeconds: esperaDaAvaliacao(dados.googleReviewWaitSeconds),
    cooldownHours: dados.cooldownHours ?? null,
    couponValidityDays: dados.couponValidityDays ?? null,
    pipelineId: dados.pipelineId ?? null,
    tagId: dados.tagId ?? null,
    whatsappId: dados.whatsappId ?? null,
    active: dados.active ?? true,
    // 128 bits, como o token da O.S. pública: não enumerável. É o que vai
    // impresso dentro do QR code.
    token: crypto.randomBytes(16).toString("hex")
  } as any);

  await gravarFatias(roleta.id, prizes);

  return ShowRouletteService(roleta.id, companyId);
};

/**
 * Grava a lista de fatias INTEIRA, numa transação.
 *
 * A tela sabe dizer o estado final e só isso; reconciliar linha a linha
 * obrigaria a tratar "sumiu da lista" como remoção — o mesmo trabalho com mais
 * formas de errar. É a decisão que os webhooks de automação já tomaram.
 *
 * **A conferência acontece ANTES de qualquer escrita.** Sem a transação, uma
 * falha no meio deixaria a roleta com metade das fatias, e o cartaz na parede
 * prometendo prêmios que a roda não tem mais.
 *
 * Fatia REMOVIDA não apaga histórico: `RouletteSpins.prizeId` é SET NULL e o
 * `prizeLabel` está copiado na linha do giro, então o cupom continua dizendo o
 * que a pessoa ganhou mesmo depois de a fatia deixar de existir.
 */
const gravarFatias = async (
  rouletteId: number,
  fatias: FatiaRecebida[]
): Promise<void> => {
  await sequelize.transaction(async t => {
    const anteriores = await RoulettePrize.findAll({
      where: { rouletteId },
      transaction: t
    });

    const mantidos = fatias
      .map(f => f.id)
      .filter((id): id is number => typeof id === "number");

    const removidos = anteriores
      .filter(a => !mantidos.includes(a.id))
      .map(a => a.id);

    if (removidos.length) {
      await RoulettePrize.destroy({
        where: { id: { [Op.in]: removidos } },
        transaction: t
      });
    }

    for (let i = 0; i < fatias.length; i += 1) {
      const f = fatias[i];
      const campos = {
        rouletteId,
        label: String(f.label).trim(),
        weight: Math.max(0, Number(f.weight ?? 1) || 0),
        color: f.color || "#682EE3",
        // Nulo é ILIMITADO e zero é ACABOU — a diferença é real, então o campo
        // vazio não pode virar 0.
        stock:
          f.stock === null || f.stock === undefined || f.stock === ("" as any)
            ? null
            : Math.max(0, Number(f.stock) || 0),
        isLose: !!f.isLose,
        active: f.active !== false,
        position: i
      };

      if (f.id && anteriores.some(a => a.id === f.id)) {
        // `stockUsed` NÃO entra: ele é o contador do que já saiu, e reescrevê-lo
        // a cada edição da campanha devolveria brindes que já foram entregues.
        // eslint-disable-next-line no-await-in-loop
        await RoulettePrize.update(campos as any, {
          where: { id: f.id },
          transaction: t
        });
      } else {
        // eslint-disable-next-line no-await-in-loop
        await RoulettePrize.create(campos as any, { transaction: t });
      }
    }
  });
};

export const UpdateRouletteService = async (
  id: number,
  dados: DadosDaRoleta,
  companyId: number
): Promise<Roulette> => {
  const roleta = await ShowRouletteService(id, companyId);

  /*
   * Os vínculos são conferidos sobre o valor FINAL, não sobre o que veio na
   * requisição: a tela manda só o que mudou, e trocar a coluna sem mandar o
   * funil é o caso comum — exatamente aquele em que os dois passariam a
   * discordar sem ninguém ver.
   */
  const vinculosFinais = {
    pipelineId:
      dados.pipelineId === undefined ? roleta.pipelineId : dados.pipelineId,
    tagId: dados.tagId === undefined ? roleta.tagId : dados.tagId,
    whatsappId:
      dados.whatsappId === undefined ? roleta.whatsappId : dados.whatsappId
  };

  if (dados.prizes) conferirFatias(dados.prizes);
  conferirAvaliacao(
    dados.googleReviewEnabled ?? roleta.googleReviewEnabled,
    dados.googleReviewUrl === undefined
      ? roleta.googleReviewUrl
      : dados.googleReviewUrl
  );
  await conferirVinculos(vinculosFinais, companyId);

  /*
   * O `token` NÃO é regravável por aqui, e isso não é esquecimento: ele está
   * impresso num cartaz colado na parede da loja. Trocá-lo por causa de uma
   * edição de texto derrubaria todos os QR codes já distribuídos, sem aviso.
   */
  await roleta.update({
    name: dados.name ?? roleta.name,
    title: dados.title ?? roleta.title,
    subtitle: dados.subtitle ?? roleta.subtitle,
    consentText: dados.consentText ?? roleta.consentText,
    whatsappMessage: dados.whatsappMessage ?? roleta.whatsappMessage,
    redeemPhone: dados.redeemPhone ?? roleta.redeemPhone,
    primaryColor: dados.primaryColor ?? roleta.primaryColor,
    requireEmail: dados.requireEmail ?? roleta.requireEmail,
    googleReviewEnabled:
      dados.googleReviewEnabled ?? roleta.googleReviewEnabled,
    googleReviewUrl:
      dados.googleReviewUrl === undefined
        ? roleta.googleReviewUrl
        : normalizarUrlDeAvaliacao(dados.googleReviewUrl),
    googleReviewWaitSeconds: esperaDaAvaliacao(
      dados.googleReviewWaitSeconds,
      roleta.googleReviewWaitSeconds
    ),
    cooldownHours:
      dados.cooldownHours === undefined
        ? roleta.cooldownHours
        : dados.cooldownHours,
    couponValidityDays:
      dados.couponValidityDays === undefined
        ? roleta.couponValidityDays
        : dados.couponValidityDays,
    pipelineId:
      dados.pipelineId === undefined ? roleta.pipelineId : dados.pipelineId,
    tagId: dados.tagId === undefined ? roleta.tagId : dados.tagId,
    whatsappId:
      dados.whatsappId === undefined ? roleta.whatsappId : dados.whatsappId,
    active: dados.active ?? roleta.active
  } as any);

  if (dados.prizes) await gravarFatias(roleta.id, dados.prizes);

  return ShowRouletteService(id, companyId);
};

/**
 * Apagar a campanha.
 *
 * Os GIROS ficam: `RouletteSpins.rouletteId` é SET NULL, e cada linha carrega o
 * nome do prêmio copiado. Um cupom no bolso de alguém não pode deixar de valer
 * porque a loja arrumou a lista de campanhas — e o lead que já entrou no funil
 * não some.
 *
 * Existe DESATIVAR (`active: false`), e é o caminho recomendado: a página passa
 * a responder 404 e o histórico continua acessível por campanha.
 */
export const DeleteRouletteService = async (
  id: number,
  companyId: number
): Promise<void> => {
  const roleta = await ShowRouletteService(id, companyId);
  await roleta.destroy();
};

interface ListaDeGiros {
  spins: RouletteSpin[];
  count: number;
  hasMore: boolean;
}

const POR_PAGINA = 20;

export const ListSpinsService = async ({
  companyId,
  rouletteId,
  status,
  searchParam,
  pageNumber = "1"
}: {
  companyId: number;
  rouletteId?: number;
  status?: string;
  searchParam?: string;
  pageNumber?: string;
}): Promise<ListaDeGiros> => {
  const where: any = { companyId };

  if (rouletteId) where.rouletteId = rouletteId;
  if (status === "pendente" || status === "resgatado") where.status = status;

  if (searchParam) {
    /*
     * `iLike` nos três campos, e não uma varredura por `LOWER()`: quem procura
     * no balcão digita o começo do nome, os últimos dígitos do telefone ou o
     * código do cupom, e não sabe em qual dos três está procurando.
     *
     * O código é normalizado antes porque ele é DITADO — quem digita `ab7km3pq`
     * sem hífen está procurando o cupom certo, e recusar por causa da forma
     * seria recusar o cupom.
     */
    const termo = String(searchParam).trim();
    where[Op.or] = [
      { name: { [Op.iLike]: `%${termo}%` } },
      { phone: { [Op.iLike]: `%${termo.replace(/[^0-9]/g, "")}%` } },
      { couponCode: { [Op.iLike]: `%${normalizarCodigoDeCupom(termo)}%` } }
    ];
  }

  const offset = POR_PAGINA * (Number(pageNumber) - 1);

  const { count, rows: spins } = await RouletteSpin.findAndCountAll({
    where,
    include: [{ model: Roulette, as: "roulette", attributes: ["id", "name"] }],
    limit: POR_PAGINA,
    offset,
    order: [["createdAt", "DESC"]]
  });

  return { spins, count, hasMore: count > offset + spins.length };
};
