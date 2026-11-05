import { QueryInterface, DataTypes } from "sequelize";

/**
 * Configuração fiscal da empresa, para emitir NFS-e pelo padrão nacional
 * (Sistema Nacional da NFS-e / DPS). Fase 1: só a configuração; nada é
 * emitido daqui.
 *
 * ## Tabela própria, nunca em `Settings`
 *
 * `GET /settings` devolve tudo para qualquer usuário logado, e aqui mora o
 * **certificado A1 da empresa e a senha dele** — com os dois, qualquer pessoa
 * assina documento fiscal em nome do CNPJ. Os dois ficam cifrados
 * (`segredoDeIntegracao`) e nunca voltam pela API.
 *
 * ## Os códigos são os do layout da DPS, não rótulos nossos
 *
 * `simplesNacional` (opSimpNac), `regimeApuracaoSN` (regApTribSN) e
 * `regimeEspecial` (regEspTrib) guardam o número que vai no XML. Guardar o
 * texto da tela obrigaria uma tradução na hora de emitir, e a tradução é o
 * lugar onde "Estimativa" vira o código errado sem erro nenhum.
 *
 * ## Nasce em HOMOLOGAÇÃO
 *
 * O ambiente de teste do portal não tem valor fiscal. Começar em produção
 * faria a primeira nota de teste ser uma nota de verdade — que só se desfaz
 * por cancelamento, com prazo.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("FiscalSettings", {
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
        allowNull: false,
        unique: true
      },
      ambiente: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "homologacao"
      },
      cnpj: { type: DataTypes.STRING, allowNull: true },
      inscricaoMunicipal: { type: DataTypes.STRING, allowNull: true },
      /** Código IBGE do município do prestador, 7 dígitos. */
      codigoMunicipio: { type: DataTypes.STRING, allowNull: true },
      /** opSimpNac: 1 não optante, 2 MEI, 3 ME/EPP. */
      simplesNacional: { type: DataTypes.INTEGER, allowNull: true },
      /** regApTribSN, só para ME/EPP: 1, 2 ou 3. */
      regimeApuracaoSN: { type: DataTypes.INTEGER, allowNull: true },
      /** regEspTrib: 0 nenhum … 6 sociedade de profissionais. */
      regimeEspecial: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      serieDps: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "1"
      },
      /**
       * O PRÓXIMO número a usar, não o último usado. Só avança por
       * `reservarNumeroDps` (UPDATE condicional), para duas notas nunca saírem
       * com o mesmo número.
       */
      proximoNumeroDps: {
        type: DataTypes.BIGINT,
        allowNull: false,
        defaultValue: 1
      },
      /** cTribNac: código de tributação nacional (item/subitem da LC 116). */
      codigoServico: { type: DataTypes.STRING, allowNull: true },
      /** cTribMun, quando o município exige. */
      codigoServicoMunicipal: { type: DataTypes.STRING, allowNull: true },
      descricaoServico: { type: DataTypes.TEXT, allowNull: true },
      aliquotaIss: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
      certificadoPfx: { type: DataTypes.TEXT, allowNull: true },
      certificadoSenha: { type: DataTypes.TEXT, allowNull: true },
      certificadoTitular: { type: DataTypes.STRING, allowNull: true },
      certificadoCnpj: { type: DataTypes.STRING, allowNull: true },
      certificadoValidoAte: { type: DataTypes.DATE, allowNull: true },
      certificadoEnviadoEm: { type: DataTypes.DATE, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("FiscalSettings");
  }
};
