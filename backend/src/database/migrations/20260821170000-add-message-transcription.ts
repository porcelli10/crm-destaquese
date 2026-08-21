import { QueryInterface, DataTypes } from "sequelize";

// A transcrição do áudio, guardada na própria mensagem.
//
// É CACHE, e é o que impede o mesmo áudio de ser transcrito de novo a cada
// abertura da conversa — transcrever custa CPU da mesma máquina que roda o
// CRM, e o texto não muda.
//
// Dois campos e não um: `transcription` nula não distingue "ninguém pediu" de
// "pedimos e falhou" ou "não há fala no áudio". Sem o status, a tela ofereceria
// o botão de novo para um áudio que já se sabe que é silêncio, e o atendente
// clicaria até desistir.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Messages", "transcription", {
      // TEXT: um áudio de dois minutos passa folgado de 255 caracteres, e foi
      // um `varchar(255)` que já derrubou o webhook do Instagram em 2026-08-07.
      type: DataTypes.TEXT,
      allowNull: true
    });

    await queryInterface.addColumn("Messages", "transcriptionStatus", {
      // `pronta` | `vazia` | `falhou` | `sem_arquivo`. Nulo = ninguém pediu.
      type: DataTypes.STRING,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Messages", "transcriptionStatus");
    await queryInterface.removeColumn("Messages", "transcription");
  }
};
