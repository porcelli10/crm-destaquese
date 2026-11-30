import { QueryInterface, DataTypes } from "sequelize";

/**
 * Fluxo da O.S., 2ª parte (2026-11-30, documento da Rapha Tech).
 *
 * - `conferidoPorId` / `conferidoEm`: dupla conferência na entrega — a SEGUNDA
 *   pessoa que conferiu aparelho, O.S. e acessórios antes de o cliente levar.
 * - `entregaAcessorios`: JSON do checklist de acessórios marcado na entrega.
 * - `fotosManutencao`: JSON [{ arquivo, status, em }] — fotos tiradas durante o
 *   reparo, mandadas ao cliente junto com o aviso do status em que foram tiradas.
 * - `avisoProntoAdiado`: o aviso de "pronto" ficou guardado porque o mesmo
 *   cliente tinha outro equipamento em serviço; sai quando o último ficar pronto.
 * - `agendaEventoId`: o compromisso criado na agenda Google para a previsão de
 *   entrega (para atualizar ou apagar quando a previsão muda).
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("ServiceOrders", "conferidoPorId", { type: DataTypes.INTEGER, allowNull: true });
    await queryInterface.addColumn("ServiceOrders", "conferidoEm", { type: DataTypes.DATE, allowNull: true });
    await queryInterface.addColumn("ServiceOrders", "entregaAcessorios", { type: DataTypes.TEXT, allowNull: true });
    await queryInterface.addColumn("ServiceOrders", "fotosManutencao", { type: DataTypes.TEXT, allowNull: true });
    await queryInterface.addColumn("ServiceOrders", "avisoProntoAdiado", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
    await queryInterface.addColumn("ServiceOrders", "agendaEventoId", { type: DataTypes.STRING, allowNull: true });
  },

  down: async (queryInterface: QueryInterface) => {
    for (const c of ["agendaEventoId", "avisoProntoAdiado", "fotosManutencao", "entregaAcessorios", "conferidoEm", "conferidoPorId"]) {
      // eslint-disable-next-line no-await-in-loop
      await queryInterface.removeColumn("ServiceOrders", c);
    }
  }
};
