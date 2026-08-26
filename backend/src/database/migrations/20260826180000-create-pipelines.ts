import { QueryInterface, DataTypes } from "sequelize";

// Mais de um funil por empresa.
//
// Até aqui o quadro do Kanban era UM por empresa: as colunas são `Tags` com
// `kanban = 1`, e pronto. Quem precisava de dois funis empilhava tudo numa
// fileira só — medido em 2026-08-26, 4 das 20 empresas com quadro já estavam
// fazendo isso:
//
//   ShoppingCell  lojistas > amigos > Suporte > Agendado > ...
//   Tupã          ... > Negociação > Pausar IA > Perdido > Fechado   (9 colunas)
//   Ritech        Suporte > Proposta > Negociação > Fechado > Perdido > Varejo
//   Smart Case    Suporte > Curriculo > Agendado > ...
//
// "lojistas", "Varejo", "Currículo" e "Pausar IA" não são etapas de funil — são
// funis ou estados diferentes sem lugar para morar. A Ritech é o caso que fecha
// o argumento: ela tem duas CONEXÕES (Varejo e Atacado) e virou uma delas numa
// coluna.
//
// **Um card vive em UM pipeline por vez.** É o que o sistema já garantia sem
// dizer: medido antes desta migration, ZERO tickets estavam em duas colunas de
// Kanban ao mesmo tempo. Nada do passado precisa ser reconciliado.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("Pipelines", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      name: {
        type: DataTypes.STRING,
        allowNull: false
      },
      // A ordem no seletor, e é ela que decide o PADRÃO da empresa: o de menor
      // posição. Uma coluna `isDefault` seria um segundo estado a manter
      // coerente — dois padrões ao mesmo tempo, ou nenhum, são estados que o
      // `position` não sabe produzir.
      position: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      // A coluna de fechamento, que lança a conversão e move o card quando o
      // valor do negócio é preenchido. Era `Settings.kanbanClosedTagId`, uma
      // por EMPRESA — com dois funis, "Fechado" do funil de vendas não é o
      // "Serviço finalizado" da assistência.
      //
      // SET NULL: apagar a coluna desliga o fechamento automático; deixar um
      // id apontando para o vazio faria o serviço procurar uma tag que não
      // existe a cada valor lançado.
      closedTagId: {
        type: DataTypes.INTEGER,
        references: { model: "Tags", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
      }
    });

    // Dois funis com o mesmo nome na mesma empresa não são distinguíveis no
    // seletor. A trava é o índice porque dois cliques simultâneos passariam os
    // dois pela conferência em memória — mesma régua dos motivos de
    // finalização.
    await queryInterface.addIndex("Pipelines", ["companyId", "name"], {
      unique: true,
      name: "pipelines_company_name_unique"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeIndex("Pipelines", "pipelines_company_name_unique");
    await queryInterface.dropTable("Pipelines");
  }
};
