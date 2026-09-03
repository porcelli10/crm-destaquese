import { Op, literal } from "sequelize";

import AppError from "../../errors/AppError";
import sequelize from "../../database";
import Roulette from "../../models/Roulette";
import RoulettePrize from "../../models/RoulettePrize";
import RouletteSpin from "../../models/RouletteSpin";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import SetTicketKanbanColumnService from "../TicketServices/SetTicketKanbanColumnService";
import GetDefaultWhatsApp from "../../helpers/GetDefaultWhatsApp";
import {
  brazilianNumberVariants,
  comDdiDoBrasil,
  ehCelularBrasileiroCompleto,
  ehEmailValido
} from "../../helpers/numeroBrasileiro";
import { fatiasVisiveis, sortearFatia } from "../../helpers/sorteioDaRoleta";
import { gerarCodigoDeCupom } from "../../helpers/codigoDeCupom";
import { logger } from "../../utils/logger";

interface Request {
  token: string;
  name: string;
  phone: string;
  email?: string | null;
}

export interface ResultadoDoGiro {
  /** Índice da fatia na lista que a página desenhou — a roda para nele. */
  premioIndex: number;
  premioId: number;
  premioLabel: string;
  ganhou: boolean;
  couponCode: string | null;
  expiresAt: Date | null;
  /** O `wa.me` já com a frase pronta, ou nulo quando não há conexão. */
  whatsappUrl: string | null;
}

const MAX_TENTATIVAS_DE_CODIGO = 5;

/**
 * Girar a roleta: sorteia, grava o cupom e transforma quem girou num lead.
 *
 * Chamado de uma página PÚBLICA, por alguém que não tem login nenhum. A
 * empresa vem SEMPRE do token da campanha, nunca do corpo do POST — mesma
 * regra do `state` assinado do callback do Google e da chave pública dos
 * cliques de origem.
 *
 * ## A ordem é: sortear e gravar primeiro, virar lead depois
 *
 * O sorteio, o estoque do brinde e a trava de repetição andam juntos e são
 * disputados; contato, atendimento e card no funil são consequência. Fazer o
 * CRM primeiro colocaria três escritas lentas dentro da janela em que duas
 * pessoas podem estar girando pelo último brinde.
 *
 * **`RouletteSpins` é o registro do lead, e o contato é a projeção dele.** Se a
 * criação do contato falhar, o cupom continua válido, a pessoa recebe o prêmio
 * que ganhou, e o nome/telefone/e-mail continuam gravados aqui — dá para
 * reprojetar depois. O contrário (derrubar o giro porque o CRM engasgou) seria
 * negar o prêmio na frente do cliente por um problema que não é dele.
 */
const GirarRoletaService = async ({
  token,
  name,
  phone,
  email
}: Request): Promise<ResultadoDoGiro> => {
  const nome = String(name || "").trim();
  if (nome.length < 2) throw new AppError("ERR_ROULETTE_NAME_REQUIRED", 400);

  // Celular completo (DDD + 9 + 8 dígitos), não "cara de telefone": o giro
  // vira lead e cupom pelo WhatsApp, e número pela metade é lead perdido.
  if (!ehCelularBrasileiroCompleto(phone)) {
    throw new AppError("ERR_ROULETTE_PHONE_INVALID", 400);
  }

  // Normalizado NO SERVIDOR. A página também carimba o 55 para o campo ficar
  // certo à vista, mas regra que mora só no navegador não é regra: basta a aba
  // estar com bundle antigo, ou alguém chamar a rota direto.
  const numero = comDdiDoBrasil(phone);

  const roleta = await Roulette.findOne({
    where: { token, active: true },
    include: [{ model: RoulettePrize, as: "prizes" }]
  });

  if (!roleta) throw new AppError("ERR_ROULETTE_NOT_FOUND", 404);

  const eMail = String(email || "").trim();
  if (roleta.requireEmail && !eMail) {
    throw new AppError("ERR_ROULETTE_EMAIL_REQUIRED", 400);
  }
  if (eMail && !ehEmailValido(eMail)) {
    throw new AppError("ERR_ROULETTE_EMAIL_INVALID", 400);
  }

  /*
   * As fatias na ordem em que a página as desenha. O índice devolvido no fim é
   * o índice DESTA lista — é ele que faz a roda parar no lugar certo, e uma
   * ordenação diferente aqui e lá faria a animação apontar para um prêmio e o
   * cupom dizer outro.
   */
  const fatias = fatiasVisiveis(roleta.prizes || []);

  if (fatias.length === 0) throw new AppError("ERR_ROULETTE_NO_PRIZES", 400);

  /* ---------------------------------------------------------------- *
   *  A parte disputada, dentro de uma transação
   * ---------------------------------------------------------------- */

  const giro = await sequelize.transaction(async t => {
    /*
     * A LINHA DA ROLETA É TRANCADA, e é isso que resolve duas corridas de uma
     * vez: dois clientes girando no mesmo instante pelo ÚLTIMO brinde, e a
     * mesma pessoa mandando o formulário duas vezes (o duplo toque no celular
     * é o caso comum, não o exótico).
     *
     * Sem a trava, as duas leituras passariam pela conferência antes de
     * qualquer escrita — e o preço é um brinde a mais entregue, que é dinheiro
     * do lojista.
     *
     * Trancar a roleta serializa os giros DAQUELA campanha, e só dela. Num
     * balcão os giros são separados por segundos; o custo é zero e a garantia
     * é total. Uma trava mais fina (por fatia) deixaria a trava de repetição
     * de fora, que é justamente a que protege contra o duplo toque.
     */
    await Roulette.findOne({
      where: { id: roleta.id },
      lock: t.LOCK.UPDATE,
      transaction: t
    });

    /*
     * Já girou?
     *
     * Pergunta por TODAS as grafias do número (com e sem o 9º dígito). É o
     * defeito que já obrigou a mesclar 43 contatos à mão em 2026-07-17: quem
     * digitasse `5511987654321` numa vez e `551187654321` na outra seria duas
     * pessoas para o banco e giraria duas vezes. A régua é a mesma do resto do
     * sistema — `brazilianNumberVariants` —, nunca uma segunda.
     */
    const grafias = brazilianNumberVariants(numero);

    const anterior = await RouletteSpin.findOne({
      where: { rouletteId: roleta.id, phone: { [Op.in]: grafias } },
      order: [["createdAt", "DESC"]],
      transaction: t
    });

    if (anterior) {
      // Nulo = uma vez só, para sempre.
      if (roleta.cooldownHours === null || roleta.cooldownHours === undefined) {
        throw new AppError("ERR_ROULETTE_ALREADY_SPUN", 409);
      }

      const liberaEm =
        new Date(anterior.createdAt).getTime() +
        roleta.cooldownHours * 60 * 60 * 1000;

      if (Date.now() < liberaEm) {
        throw new AppError("ERR_ROULETTE_COOLDOWN", 409);
      }
    }

    const fatia = sortearFatia(fatias);
    if (!fatia) throw new AppError("ERR_ROULETTE_NO_PRIZES", 409);

    /*
     * A baixa do estoque é CONDICIONAL, no mesmo formato do `MoveStockService`:
     * zero linhas afetadas quer dizer que o
     * último acabou entre o sorteio e agora.
     *
     * Dentro da transação trancada isso não deveria acontecer — mas a trava
     * protege desta rota, e o painel também mexe no estoque do prêmio. Ler,
     * comparar e gravar é o caminho para o brinde negativo.
     */
    if (!fatia.isLose && fatia.stock !== null && fatia.stock !== undefined) {
      const [afetadas] = await RoulettePrize.update(
        { stockUsed: literal('"stockUsed" + 1') } as any,
        {
          where: {
            id: fatia.id,
            stockUsed: { [Op.lt]: fatia.stock }
          },
          transaction: t
        }
      );

      if (!afetadas) throw new AppError("ERR_ROULETTE_PRIZE_OUT_OF_STOCK", 409);
    }

    const ganhou = !fatia.isLose;

    const expiresAt =
      ganhou && roleta.couponValidityDays
        ? new Date(Date.now() + roleta.couponValidityDays * 24 * 60 * 60 * 1000)
        : null;

    /*
     * O código é sorteado e gravado até o índice único aceitar.
     *
     * Colisão em 23^8 é desprezível, mas "desprezível" não é "impossível", e o
     * preço de errar é um brinde entregue duas vezes. Quem GARANTE é o índice;
     * o laço só evita que uma colisão vire erro na cara do cliente.
     */
    for (let tentativa = 1; ; tentativa += 1) {
      const couponCode = ganhou ? gerarCodigoDeCupom() : null;

      try {
        // eslint-disable-next-line no-await-in-loop
        return await RouletteSpin.create(
          {
            companyId: roleta.companyId,
            rouletteId: roleta.id,
            prizeId: fatia.id,
            // Fotografia: renomear a fatia amanhã não reescreve o que esta
            // pessoa ganhou hoje.
            prizeLabel: fatia.label,
            name: nome,
            phone: numero,
            email: eMail || null,
            couponCode,
            status: "pendente",
            expiresAt
          } as any,
          { transaction: t }
        );
      } catch (err: any) {
        const colidiu = String(err?.name || "").includes("UniqueConstraint");
        if (!colidiu || tentativa >= MAX_TENTATIVAS_DE_CODIGO) throw err;
      }
    }
  });

  /* ---------------------------------------------------------------- *
   *  Fora da transação: o lead no CRM
   * ---------------------------------------------------------------- */

  const fatiaSorteada = fatias.find(f => f.id === giro.prizeId);
  const premioIndex = fatias.findIndex(f => f.id === giro.prizeId);

  let whatsappUrl: string | null = null;

  try {
    /*
     * A conexão é resolvida DEFENSIVAMENTE, e isso não é excesso de zelo:
     * `GetDefaultWhatsApp` LANÇA quando a empresa não tem número conectado —
     * e ele estava sendo a primeira linha deste bloco.
     *
     * O efeito seria perder o lead inteiro justamente quando a conexão está
     * fora do ar, que não é caso raro: basta o número cair por alguns minutos
     * enquanto alguém gira no balcão. O CONTATO NÃO DEPENDE DE CONEXÃO
     * NENHUMA; só o atendimento e o `wa.me` dependem.
     */
    let conexao: Whatsapp | null = null;
    try {
      conexao = roleta.whatsappId
        ? await Whatsapp.findOne({
            where: { id: roleta.whatsappId, companyId: roleta.companyId }
          })
        : await GetDefaultWhatsApp(roleta.companyId);
    } catch (err) {
      logger.warn(
        `[roleta] giro ${giro.id}: sem conexão disponível na empresa ${roleta.companyId} — o contato entra assim mesmo`
      );
    }

    /*
     * O contato passa pelo `CreateOrUpdateContactService` de sempre — é ele
     * que trata o 9º dígito e que NÃO sobrescreve nome posto por atendente.
     * Por isso o nome do formulário também fica gravado no giro: senão, o
     * cliente que já existe como "Cliente 5511" perderia o nome que acabou de
     * digitar.
     */
    const contato = await CreateOrUpdateContactService({
      name: nome,
      number: numero,
      email: eMail || "",
      isGroup: false,
      companyId: roleta.companyId,
      whatsappId: conexao?.id
    });

    let ticketId: number | null = null;

    if (conexao) {
      /*
       * Reaproveita o atendimento que o contato já tem NESTA conexão — o
       * índice único de `Tickets` é `(contactId, companyId, whatsappId)`, e
       * tentar criar um segundo estouraria.
       *
       * **Nada é tocado no que já existe**: nem status, nem dono, nem
       * `updatedAt`. Um cliente antigo girando a roleta não pode fazer a
       * conversa dele pular para o topo da fila de todo mundo, nem reabrir um
       * atendimento que a equipe fechou.
       */
      const existente = await Ticket.findOne({
        where: {
          contactId: contato.id,
          companyId: roleta.companyId,
          whatsappId: conexao.id
        }
      });

      if (existente) {
        ticketId = existente.id;
      } else {
        /*
         * Nasce FECHADO, e isso é decisão do Fabio em 2026-08-27.
         *
         * O card aparece no funil, mas NÃO entra na aba FixIA: quem preencheu
         * um formulário não está esperando resposta, e misturá-lo com quem
         * escreveu inflaria justamente a fila que a equipe usa para se
         * organizar. Quando a pessoa mandar o WhatsApp pelo botão de resgate,
         * o `FindOrCreateTicketService` reabre em `pending` sozinho, com a
         * conversa. É o mesmo caminho da importação de histórico.
         */
        const novo = await Ticket.create({
          contactId: contato.id,
          companyId: roleta.companyId,
          whatsappId: conexao.id,
          status: "closed",
          isGroup: false,
          unreadMessages: 0
        } as any);
        ticketId = novo.id;
      }

      if (ticketId && roleta.tagId) {
        // A implementação ÚNICA de trocar de coluna. Uma escrita direta em
        // `TicketTag` deixaria o card em duas colunas e sem funil — e é ela
        // que carimba o `pipelineId` da coluna de destino, por isso o funil da
        // roleta não precisa ser aplicado quando há coluna.
        await SetTicketKanbanColumnService({
          ticketId,
          tagId: roleta.tagId,
          companyId: roleta.companyId
        });
      } else if (ticketId && roleta.pipelineId) {
        /*
         * Funil escolhido SEM coluna: o card nasce na raia padrão daquele
         * quadro.
         *
         * É o caso que motivou o campo — a Empresa 1 tem um funil "Roleta" sem
         * nenhuma coluna, criado justamente para receber estes leads. Sem isto
         * o ticket ficaria com `pipelineId` nulo, que o Kanban lê como "o
         * quadro padrão da empresa": o lead apareceria no funil errado.
         *
         * `silent` porque a lista de atendimentos ordena por `updatedAt`, e um
         * cliente antigo girando a roleta não pode fazer a conversa dele pular
         * para o topo da fila de todo mundo — a mesma razão que faz o ticket
         * existente ser reaproveitado sem nada ser tocado.
         */
        await Ticket.update(
          { pipelineId: roleta.pipelineId },
          { where: { id: ticketId }, silent: true }
        );
      }
    }

    await giro.update({ contactId: contato.id, ticketId }, { silent: true });

    if (roleta.redeemPhone && giro.couponCode) {
      const texto = (
        roleta.whatsappMessage ||
        "Olá! Ganhei {{premio}} na roleta e quero resgatar. Meu cupom é {{cupom}}"
      )
        .split("{{cupom}}")
        .join(giro.couponCode)
        .split("{{premio}}")
        .join(giro.prizeLabel);

      const destino = roleta.redeemPhone.replace(/[^0-9]/g, "");

      whatsappUrl = `https://wa.me/${destino}?text=${encodeURIComponent(
        texto
      )}`;
    }
  } catch (err) {
    /*
     * NUNCA derruba o giro. A pessoa já viu a roda parar, e o prêmio é dela.
     *
     * O lead não se perde: nome, telefone e e-mail estão na linha de
     * `RouletteSpins`, que já foi gravada. O que falta é a projeção no CRM, e
     * ela é refazível — o contrário não seria.
     */
    /*
     * `err.message`, e não `${err}`.
     *
     * O `AppError` deste projeto NÃO estende `Error`, então interpolá-lo
     * escreve `[object Object]` no log — foi exatamente o que apareceu na
     * primeira execução real, e a linha existia justamente para dizer o
     * motivo. Log que engole a causa é pior do que não ter log: ele dá a
     * impressão de que se sabe o que houve.
     */
    logger.error(
      `[roleta] giro ${giro.id} gravado, mas falhou ao virar lead: ${
        (err as any)?.message || err
      }`
    );
  }

  return {
    premioIndex,
    premioId: giro.prizeId as number,
    premioLabel: giro.prizeLabel,
    ganhou: !fatiaSorteada?.isLose,
    couponCode: giro.couponCode,
    expiresAt: giro.expiresAt,
    whatsappUrl
  };
};

export default GirarRoletaService;
