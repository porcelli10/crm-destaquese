/*
 * Cria no funil os leads da roleta que giraram SEM a empresa ter conexão.
 *
 *   node dist/scripts/reprojetarGirosDaRoleta.js <rouletteId> [--simular]
 *
 * ## Por que ele existe
 *
 * O `GirarRoletaService` grava o giro e o contato sempre, mas o TICKET (que é
 * o card do Kanban) só nasce se a empresa tem um WhatsApp conectado — e ele
 * não derruba o giro quando não tem, de propósito. Em 2026-09-03 o Empório
 * Capital pôs o cartaz na parede às 12h e só conectou o número às 15h: 11
 * giros ficaram com contato e sem card. Este script refaz a projeção com a
 * MESMA regra do caminho ao vivo (ticket fechado, coluna/funil da campanha,
 * `silent` para não subir na fila).
 */
import "../bootstrap";
import sequelize from "../database";
import Roulette from "../models/Roulette";
import RouletteSpin from "../models/RouletteSpin";
import Ticket from "../models/Ticket";
import Whatsapp from "../models/Whatsapp";
import GetDefaultWhatsApp from "../helpers/GetDefaultWhatsApp";
import SetTicketKanbanColumnService from "../services/TicketServices/SetTicketKanbanColumnService";

const executar = async () => {
  const [idArg, ...flags] = process.argv.slice(2);
  const rouletteId = Number(idArg);
  const simular = flags.includes("--simular");
  if (!rouletteId) throw new Error("uso: <rouletteId> [--simular]");

  const roleta = await Roulette.findByPk(rouletteId);
  if (!roleta) throw new Error(`roleta ${rouletteId} não existe`);

  const conexao = roleta.whatsappId
    ? await Whatsapp.findOne({
        where: { id: roleta.whatsappId, companyId: roleta.companyId }
      })
    : await GetDefaultWhatsApp(roleta.companyId);
  if (!conexao) throw new Error("empresa ainda sem conexão");

  const giros = await RouletteSpin.findAll({
    where: { rouletteId, ticketId: null } as any,
    order: [["id", "ASC"]]
  });

  console.log(
    `roleta ${roleta.id} (${roleta.name}) · conexão ${conexao.id} · ${giros.length} giro(s) sem card${simular ? " · SIMULAÇÃO" : ""}`
  );

  let criados = 0;
  let reaproveitados = 0;
  for (const giro of giros) {
    if (!giro.contactId) {
      console.log(`  giro ${giro.id} sem contato — pulado`);
      continue;
    }
    const existente = await Ticket.findOne({
      where: {
        contactId: giro.contactId,
        companyId: roleta.companyId,
        whatsappId: conexao.id
      }
    });
    console.log(
      `  giro ${giro.id} ${giro.name} ${giro.phone} → ${existente ? `ticket ${existente.id} (já existia)` : "ticket novo"}`
    );
    if (simular) continue;

    let ticketId = existente?.id ?? null;
    if (!ticketId) {
      const novo = await Ticket.create({
        contactId: giro.contactId,
        companyId: roleta.companyId,
        whatsappId: conexao.id,
        status: "closed",
        isGroup: false,
        unreadMessages: 0
      } as any);
      ticketId = novo.id;
      criados += 1;
    } else {
      reaproveitados += 1;
    }

    if (roleta.tagId) {
      await SetTicketKanbanColumnService({
        ticketId,
        tagId: roleta.tagId,
        companyId: roleta.companyId
      });
    } else if (roleta.pipelineId) {
      await Ticket.update(
        { pipelineId: roleta.pipelineId },
        { where: { id: ticketId }, silent: true }
      );
    }
    await giro.update({ ticketId }, { silent: true });
  }

  console.log(`\n  criados: ${criados} · reaproveitados: ${reaproveitados}`);
};

executar()
  .then(async () => {
    await sequelize.close();
    process.exit(0);
  })
  .catch(async erro => {
    console.error(`\nERRO: ${erro?.message || erro}`);
    try {
      await sequelize.close();
    } catch (falha) {
      /* já fechou */
    }
    process.exit(1);
  });
