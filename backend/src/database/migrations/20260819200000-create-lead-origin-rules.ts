import { QueryInterface, DataTypes } from "sequelize";

// As frases que identificam de onde o lead veio.
//
// Uma linha aqui é uma DECISÃO de alguém, não um palpite do sistema. As
// sugestões são calculadas na hora, agrupando a 1ª mensagem dos atendimentos
// (ver `SugerirMarcadoresService`) — elas não viram linha nenhuma até serem
// confirmadas ou ignoradas na tela.
//
// Por isso `status` tem "ignorada": sem ela, uma frase recusada voltaria ao
// topo da lista de sugestões toda vez que alguém abrisse a tela, e a lista
// nunca ficaria vazia.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("LeadOriginRules", {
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
      // A frase NORMALIZADA (minúsculas, sem acento, espaços colapsados) —
      // é por ela que a mensagem que chega é comparada. Guardar o texto cru
      // aqui faria "Olá!" e "Ola !" virarem regras diferentes para a mesma
      // campanha.
      marcador: {
        type: DataTypes.TEXT,
        allowNull: false
      },
      // O texto como o cliente escreveu, para a tela mostrar. A frase
      // normalizada é ilegível ("ola, vim do google e gostaria...") e ninguém
      // reconheceria a própria campanha nela.
      exemplo: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      // "google", "site", "meta", "instagram", "tiktok", "outro". A lista
      // fechada vive em `helpers/plataformasDeOrigem.ts`.
      plataforma: {
        type: DataTypes.STRING,
        allowNull: false
      },
      // O nome que a pessoa dá à campanha. Duas frases podem apontar para a
      // mesma campanha — é assim que as variações de um anúncio ("...para
      // Conserto de notebook", "...para notebook") se juntam num número só.
      campanha: {
        type: DataTypes.STRING,
        allowNull: true
      },
      // "confirmada" | "ignorada"
      status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "confirmada"
      },
      // Quem decidiu. `SET NULL` e não `CASCADE`: a regra continua valendo
      // depois que a pessoa sai da empresa — apagar a regra junto com o
      // usuário faria a origem de milhares de atendimentos sumir.
      confirmedByUserId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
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

    // A mesma frase não pode ter duas decisões na mesma empresa. Entre
    // empresas ela se repete o tempo todo: "Olá! Tenho interesse e queria
    // mais informações" aparece nas empresas 4, 9 e 13, e cada uma tem a
    // própria campanha por trás dela.
    await queryInterface.addIndex("LeadOriginRules", ["companyId", "marcador"], {
      unique: true,
      name: "lead_origin_rules_company_marcador_unique"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("LeadOriginRules");
  }
};
