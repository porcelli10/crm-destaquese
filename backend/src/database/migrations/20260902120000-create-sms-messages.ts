import { QueryInterface, DataTypes } from "sequelize";

/**
 * Uma linha por SMS que CHEGOU ao provedor — e o status de entrega dele.
 *
 * ## O buraco que ela fecha
 *
 * No BYOA o CRM não debita nada, então **não há linha em `SmsTransactions`**:
 * até aqui, um SMS enviado pela conta do cliente não deixava rastro nenhum no
 * banco, só uma linha no log do container — que some. Foi isso que travou o
 * diagnóstico de 2026-08-25 na Comtele, com o cliente jurando que a mensagem
 * não chegou e nada aqui capaz de responder.
 *
 * A Comtele tem relatório para consultar (`GET /reports/messages/sent`), e é
 * ele que responde por lá. **O Dizparos não tem**: ele entrega status por
 * WEBHOOK, e webhook que não é guardado é evento perdido. Sem esta tabela, a
 * aba Entregas fica permanentemente vazia naquele provedor.
 *
 * ## A régua do que vira linha
 *
 * Grava-se o que **chegou ao provedor** — aceito ou recusado por ele. O que é
 * barrado antes (número curto, descadastro, sem saldo, teto diário) não vira
 * linha: não houve mensagem, e esses caminhos já têm registro próprio.
 *
 * A régua é do CRM, não do provedor: a Comtele nova não devolve id de
 * mensagem (`object` vem nulo), então as linhas dela nascem sem `reference` e
 * **nunca saem de `aceito`**. Elas continuam ganhando o lugar por carregarem
 * o que o relatório do provedor não sabe — a campanha, a origem e a contagem
 * de segmentos, isto é, QUEM no CRM causou aquele SMS.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("SmsMessages", {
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
      /**
       * Fotografia, como `Tickets.closeReason`: a empresa pode trocar de
       * provedor amanhã, e a linha continua dizendo por onde AQUELE SMS saiu.
       */
      provider: { type: DataTypes.STRING, allowNull: false },
      /**
       * O id da mensagem NO provedor — `messages[].reference` no Dizparos.
       *
       * **É a única coisa que amarra o webhook de status a esta linha.** Nulo
       * é caso normal e não é defeito: a Comtele nova não devolve id nenhum.
       */
      reference: { type: DataTypes.STRING, allowNull: true },
      number: { type: DataTypes.STRING, allowNull: false },
      /** O texto que saiu. É o que a loja quer reler ao investigar. */
      body: { type: DataTypes.TEXT, allowNull: true },
      /**
       * Segmentos, contados por `helpers/smsSegments` no instante do envio.
       *
       * O relatório do provedor não diz isso, e é o número que explica a
       * fatura: um acento joga a mensagem de 160 para 70 caracteres.
       */
      segments: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      /**
       * A escala do CRM (`helpers/statusDeSms`), nunca o número do provedor:
       * o próximo provedor numera diferente, e a tela não pode ter um `if`
       * por fornecedor.
       */
      status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "aceito"
      },
      /**
       * O `type` cru do provedor. A escala do CRM colapsa de propósito coisas
       * que ele separa — "Lista negra" (1004) e "Rejeitado no broker" (2004)
       * são as duas `rejeitado` —, e quem depura precisa do número.
       */
      statusCode: { type: DataTypes.INTEGER, allowNull: true },
      /**
       * O `type_description` cru, ou o motivo da recusa no envio. TEXT porque
       * a mensagem de erro de um provedor pode trazer um HTML inteiro junto.
       */
      statusDetail: { type: DataTypes.TEXT, allowNull: true },
      /** Quando o ÚLTIMO status chegou. Nulo = só o envio, nenhum evento. */
      statusAt: { type: DataTypes.DATE, allowNull: true },
      /**
       * O `webhook_event_id` do último evento aplicado.
       *
       * A documentação do Dizparos diz que webhook com falha é reprocessado
       * até 3 vezes, com 5 min de intervalo — o mesmo evento volta. A ordem
       * de status já torna a reaplicação inofensiva; isto a torna também
       * **gratuita**, e deixa rastro de qual evento produziu o estado atual.
       */
      lastEventId: { type: DataTypes.STRING, allowNull: true },
      /**
       * A resposta do destinatário (webhook tipo 3000).
       *
       * Fica AQUI e não vira mensagem de ticket: SMS não é um canal do CRM —
       * receber de verdade exigiria número dedicado, como já está anotado no
       * motor de SMS. Guardá-la é o que impede a resposta de sumir.
       */
      reply: { type: DataTypes.TEXT, allowNull: true },
      repliedAt: { type: DataTypes.DATE, allowNull: true },
      /**
       * SET NULL: apagar uma campanha não pode apagar o registro de que a
       * mensagem saiu — é justamente quando alguém vai olhar.
       */
      campaignId: {
        type: DataTypes.INTEGER,
        references: { model: "Campaigns", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      /** "cobranca", "automacao", "avulso"… — o que no CRM causou o envio. */
      origin: { type: DataTypes.STRING, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    /*
     * ÚNICO e PARCIAL.
     *
     * Único porque é por ele que o webhook acha a linha: duas linhas com a
     * mesma referência fariam o status cair numa delas, ao acaso, e a outra
     * ficaria mentindo para sempre. Gerador de id é probabilidade; índice é
     * garantia — a mesma decisão do código do cupom da roleta.
     *
     * Parcial porque `reference` é NULO no caminho da Comtele, e em SQL um
     * nulo nunca é igual a outro: sem o `WHERE`, o índice deixaria passar
     * quantos nulos quisessem (o que se quer) mas custaria carregá-los à toa.
     */
    await queryInterface.addIndex("SmsMessages", ["companyId", "reference"], {
      name: "sms_messages_company_reference",
      unique: true,
      where: { reference: { [require("sequelize").Op.ne]: null } } as any
    });

    /* A aba Entregas lista por empresa e data, do mais novo para o mais velho. */
    await queryInterface.addIndex("SmsMessages", ["companyId", "createdAt"], {
      name: "sms_messages_company_created"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("SmsMessages");
  }
};
