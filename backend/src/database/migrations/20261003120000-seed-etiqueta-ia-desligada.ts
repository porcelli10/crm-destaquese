import { QueryInterface } from "sequelize";

// A etiqueta que desliga o agente de IA num contato (2026-10-03) — ver
// services/TicketServices/EtiquetaQuePausaAgenteService.ts.
//
// Empresa nova ganha a etiqueta no CreateCompanyService; esta migration semeia
// as que já existem. Uma homônima sem a marca é marcada em vez de duplicada (o
// AddTagToContactService acha etiqueta por nome).
//
// Nenhum contato muda de estado com isto: a etiqueta nasce sem atendimento
// nenhum. Só pô-la num atendimento pausa o agente.
//
// O down não apaga: a esta altura ela pode estar em atendimentos, e apagar
// soltaria agentes calados de propósito. Para desfazer o comportamento basta
// desmarcar o campo.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    // Etiqueta comum que JÁ tinha a marca fica marcada, de propósito: até
    // hoje a marca era inerte em etiqueta, e quem a ligou queria a IA fora
    // daquela etapa (medido em 2026-10-03: "Parceiros", empresa 60 — Infolan,
    // 18 atendimentos; confirmado com o Fábio). A partir daqui ela passa a
    // valer: pôr pausa, e nada retoma enquanto estiver lá.
    // 1) Homônima criada na mão: marca em vez de duplicar.
    await queryInterface.sequelize.query(`
      UPDATE "Tags" SET "manterAgentePausado" = true, "updatedAt" = NOW()
      WHERE kanban = 0 AND name = 'IA Desligada';
    `);
    // 2) As demais empresas ganham a etiqueta.
    await queryInterface.sequelize.query(`
      INSERT INTO "Tags" (name, color, "companyId", kanban, position, "manterAgentePausado", "createdAt", "updatedAt")
      SELECT 'IA Desligada', '#DC2626', c.id, 0, 0, true, NOW(), NOW()
      FROM "Companies" c
      WHERE NOT EXISTS (
        SELECT 1 FROM "Tags" o
        WHERE o."companyId" = c.id AND o.kanban = 0 AND o.name = 'IA Desligada'
      );
    `);
  },

  down: async () => {
    /* intencionalmente vazio — ver cabeçalho */
  }
};
