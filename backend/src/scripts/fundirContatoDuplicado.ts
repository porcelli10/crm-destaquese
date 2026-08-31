/*
 * Junta no contato real o CONTATO-FANTASMA criado pelo disparo de template com
 * número incompleto.
 *
 *   node dist/scripts/fundirContatoDuplicado.js <companyId> [opções]
 *
 *   --modo=incompleto    (padrão) contato com número sem DDD -> contato real
 *   --modo=nono-digito   grafia COM o 9º dígito -> a que tem a conversa
 *   --simular      não grava nada; decide tudo e relata
 *   --limite=N     processa no máximo N pares (teste curto)
 *   --levar-nome   leva o nome do fantasma para o contato real (ver abaixo)
 *
 * ## Dois modos, uma fusão
 *
 * Os dois estragos vêm do MESMO defeito — o disparo de template criando
 * contato a partir do número digitado —, em graus diferentes de digitação:
 *
 * - **`incompleto`**: faltou o DDD ("994013297"), e nasceu um contato que a
 *   Meta nem devolve no webhook.
 * - **`nono-digito`**: o número veio completo mas COM o 9 ("5592994914773"),
 *   enquanto o WhatsApp entrega sem ele nos DDDs que o omitem (92, 97). São
 *   duas grafias da mesma pessoa, e `brazilianNumberVariants` casa as duas —
 *   por isso aqui não há camada de sufixo nem ambiguidade possível.
 *
 * Medido na IBTECH em 2026-08-31: o mesmo cliente chegou a ter QUATRO
 * contatos — `559294914773`, `5592994914773`, `92994914773` e `994914773`.
 *
 * A mecânica de fusão é uma só. Duas implementações divergiriam justamente no
 * silêncio (uma repontando a linha do tempo e a outra não), e o sintoma
 * apareceria meses depois como "o histórico daquele cliente sumiu".
 *
 * ## O que produziu esses contatos
 *
 * `OfficialTemplateController` criava o contato com o número CRU digitado — só
 * sem os não-dígitos. Quem informava o número local sem DDD ("994013297")
 * ganhava um contato com esse número e um atendimento novo junto.
 *
 * O defeito era invisível porque **a Meta entrega assim mesmo**: o template
 * saía para "994013297" e o wamid voltava com 559294013297, ack 3. A resposta
 * do cliente, essa, chega pelo webhook com o número COMPLETO — que não é
 * variante do 9º dígito do número curto — e cai no contato de verdade, em
 * OUTRO atendimento. A conversa rachava em duas.
 *
 * Corrigido na origem em 2026-08-31 (`helpers/numeroDeDestinoDoTemplate`).
 * Este script trata o que já aconteceu: medido na IBTECH, 144 contatos assim,
 * 127 duplicando um contato real e 120 com a conversa partida — num deles a
 * loja mandou o mesmo template TRÊS vezes achando que o cliente não respondia,
 * enquanto ele escrevia 27 mensagens do outro lado.
 *
 * ## O casamento tem DUAS camadas, e a segunda pode ser ambígua
 *
 * 1. **Exata**: número de 10 ou 11 dígitos ganha o 55 (`comDdiDoBrasil`) e é
 *    procurado por todas as grafias do 9º dígito. É o mesmo casamento que o
 *    `CreateOrUpdateContactService` faz, então não há palpite nenhum.
 * 2. **Por sufixo**: 8 ou 9 dígitos não têm DDD, e a única pista são os 8
 *    últimos dígitos. Eles NÃO são únicos entre DDDs — `5592 94013297` e
 *    `5511 94013297` são pessoas diferentes com o mesmo sufixo.
 *
 * Por isso a camada 2 exige **exatamente um** candidato. Mais de um e o par é
 * PULADO, com os dois nomes impressos: fundir a pessoa errada mistura duas
 * conversas e não tem desfazer. Medido antes de rodar: 8 dos 144 são ambíguos.
 *
 * ## O nome NÃO é tocado, e isso foi decidido olhando o resultado
 *
 * Dos fantasmas pareados, 91 foram NOMEADOS pela equipe — "RAIMUNDO 14524 AGEN
 * 28.08", com o número da O.S. e a data do agendamento —, e a tentação é levar
 * esse nome para o contato real: ele é o mais recente e foi escrito por quem
 * estava com o caso na mão.
 *
 * A simulação mostrou o preço. Vários pares têm nomes que descrevem PESSOAS
 * diferentes no mesmo telefone (aparelho de família, número da loja):
 *
 *     "Luis AGEN 31.08"  (996171887) -> "🌻Arlete Carvalho🌻"
 *     "CDA 14520"        (984076491) -> "Grupo 14433"
 *
 * Sobrescrever apagaria um nome que uma pessoa escreveu, em massa e sem
 * ninguém olhar caso a caso. Decisão do Fabio em 2026-08-31: **fundir a
 * conversa, não mexer no nome**. A anotação perdida está no relatório e na
 * própria O.S.
 *
 * `--levar-nome` existe para quem quiser o contrário e estiver olhando o
 * resultado — e mesmo assim ele só age quando o nome do fantasma não é só
 * dígitos (o número da O.S. sozinho não é nome de ninguém).
 *
 * ## O destino não é tocado, exceto pelo que a fusão exige
 *
 * Status, `unreadMessages`, `lastMessage` e **`updatedAt`** ficam como estão: a
 * lista ordena por `updatedAt`, e mexer nele faria centenas de conversas
 * antigas pularem para o topo da fila de todo mundo. Por isso tudo aqui é SQL
 * cru — o Sequelize carimbaria `updatedAt` em JavaScript.
 *
 * ## `Messages.contactId` é CASCADE, e é isso que obriga a ordem
 *
 * Apagar o contato-fantasma ANTES de repontar as mensagens dele apagaria as
 * mensagens junto. O DELETE do contato é sempre o último passo da transação.
 */
import "../bootstrap";
import http from "http";
import { QueryTypes, Transaction } from "sequelize";
import sequelize from "../database";
import { initIO } from "../libs/socket";
import {
  comDdiDoBrasil,
  brazilianNumberVariants
} from "../helpers/numeroBrasileiro";

const argumentos = process.argv.slice(2);
const companyId = Number(argumentos[0]);

const opcao = (nome: string, padrao = ""): string => {
  const achado = argumentos.find(a => a.startsWith(`--${nome}=`));
  return achado ? achado.split("=").slice(1).join("=") : padrao;
};

const simular = argumentos.includes("--simular");
const levarNome = argumentos.includes("--levar-nome");
const limite = Number(opcao("limite", "0"));

const MODOS = ["incompleto", "nono-digito"] as const;
type Modo = (typeof MODOS)[number];
const modo = opcao("modo", "incompleto") as Modo;

if (!MODOS.includes(modo)) {
  console.error(`--modo aceita: ${MODOS.join(" | ")}`);
  process.exit(1);
}

if (!companyId) {
  console.error(
    "uso: node dist/scripts/fundirContatoDuplicado.js <companyId> [--modo=incompleto|nono-digito] [--simular] [--limite=N] [--levar-nome]"
  );
  process.exit(1);
}

interface Contato {
  id: number;
  name: string;
  number: string;
}

interface TicketLinha {
  id: number;
  whatsappId: number | null;
}

const soDigitos = (valor: string): boolean => /^[0-9]+$/.test(valor);

const executar = async (): Promise<void> => {
  console.log(
    `\n=== fundir contato duplicado — empresa ${companyId} | modo ${modo} ===`
  );
  if (simular) console.log("  [SIMULAÇÃO] nada será gravado");

  /*
   * A ORIGEM muda com o modo; a fusão logo abaixo é a mesma. Duas
   * implementações da mecânica divergiriam justamente no silêncio — uma
   * repontando a linha do tempo e a outra não —, e o sintoma apareceria meses
   * depois como "o histórico daquele cliente sumiu".
   */
  const origem =
    modo === "incompleto"
      ? `AND number ~ '^[0-9]+$' AND length(number) < 12`
      : `AND number ~ '^55[0-9]{11}$' AND substr(number, 5, 1) = '9'`;

  const fantasmas = await sequelize.query<Contato>(
    `SELECT id, name, number FROM "Contacts"
      WHERE "companyId" = :companyId
        AND NOT "isGroup"
        ${origem}
      ORDER BY id`,
    { replacements: { companyId }, type: QueryTypes.SELECT }
  );

  console.log(
    `  candidatos a origem: ${fantasmas.length}` +
      (modo === "nono-digito" ? " (grafia COM o 9º dígito)" : "") +
      "\n"
  );

  if (!simular) {
    // Ver `fundirHistoricoDuplicado` para por que o socket precisa ser
    // inicializado aqui, e por que os emits não alcançam as telas abertas.
    initIO(http.createServer());
  }

  let fundidos = 0;
  let semPar = 0;
  let ambiguos = 0;
  let falhas = 0;
  let msgsMovidas = 0;
  let ticketsApagados = 0;
  let ticketsAdotados = 0;

  for (const f of fantasmas) {
    if (limite && fundidos >= limite) break;

    /*
     * Camada 1 — exata. Só vale quando o número ganha DDI, ou seja, quando ele
     * já trazia DDD. Aqui não há palpite: é o mesmo casamento do
     * `CreateOrUpdateContactService`.
     */
    const comDdi = comDdiDoBrasil(f.number);
    let candidatos: Contato[] = [];
    let camada = "exata";

    if (comDdi.length >= 12) {
      candidatos = await sequelize.query<Contato>(
        `SELECT id, name, number FROM "Contacts"
          WHERE "companyId" = :companyId AND id <> :fid
            AND number IN (:grafias)
          ORDER BY id`,
        {
          replacements: {
            companyId,
            fid: f.id,
            grafias: brazilianNumberVariants(comDdi)
          },
          type: QueryTypes.SELECT
        }
      );
    }

    /*
     * Camada 2 — por sufixo, e só com UM candidato. Os 8 últimos dígitos se
     * repetem entre DDDs; dois candidatos querem dizer que não dá para saber
     * qual é a pessoa, e o preço de errar é misturar duas conversas.
     */
    if (!candidatos.length && modo === "incompleto") {
      camada = "sufixo";
      candidatos = await sequelize.query<Contato>(
        `SELECT id, name, number FROM "Contacts"
          WHERE "companyId" = :companyId AND id <> :fid
            AND length(number) >= 12
            AND right(number, 8) = right(:num, 8)
          ORDER BY id`,
        {
          replacements: { companyId, fid: f.id, num: f.number },
          type: QueryTypes.SELECT
        }
      );
    }

    if (!candidatos.length) {
      semPar += 1;
      console.log(`  - ${f.id} "${f.name}" (${f.number}): sem contato real`);
      continue;
    }

    if (candidatos.length > 1) {
      ambiguos += 1;
      console.log(
        `  ! ${f.id} "${f.name}" (${f.number}): AMBÍGUO, ${candidatos.length} candidatos ` +
          `(${candidatos
            .map(c => `${c.id} ${c.number} "${c.name}"`)
            .join(" | ")}) — pulado`
      );
      continue;
    }

    const destino = candidatos[0];

    /*
     * A DIREÇÃO é conferida pelo volume, não presumida pela grafia.
     *
     * A conversa vai da origem para o destino, e mover a maior para dentro da
     * menor é o mesmo estrago com o sinal trocado. Medido nos 13 pares do 9º
     * dígito da IBTECH: o lado sem o 9 tem de 17 a 176 mensagens e o lado com
     * o 9 tem de 0 a 3 — quase sempre só o template que criou o duplicado. A
     * regra vale para os dois modos, e é ela que torna desnecessário cravar
     * "a grafia sem o 9 é a canônica": onde o volume disser o contrário, o par
     * é PULADO em vez de fundido ao contrário.
     */
    const [volume] = await sequelize.query<{
      origem: string;
      destino: string;
    }>(
      `SELECT
         (SELECT count(*) FROM "Messages" m JOIN "Tickets" t ON t.id = m."ticketId"
           WHERE t."contactId" = :fid) AS origem,
         (SELECT count(*) FROM "Messages" m JOIN "Tickets" t ON t.id = m."ticketId"
           WHERE t."contactId" = :dest) AS destino`,
      {
        replacements: { fid: f.id, dest: destino.id },
        type: QueryTypes.SELECT
      }
    );

    const msgsOrigem = Number(volume.origem);
    const msgsDestino = Number(volume.destino);

    if (msgsOrigem > msgsDestino) {
      ambiguos += 1;
      console.log(
        `  ! ${f.id} "${f.name}" (${f.number}): a ORIGEM tem mais conversa ` +
          `(${msgsOrigem} contra ${msgsDestino} de ${destino.id} "${destino.name}") — pulado`
      );
      continue;
    }

    if (simular) {
      fundidos += 1;
      console.log(
        `  ~ ${f.id} "${f.name}" (${f.number}) -> ${destino.id} "${destino.name}" (${destino.number}) [${camada}]`
      );
      continue;
    }

    try {
      await sequelize.transaction(async (transaction: Transaction) => {
        const ticketsF = await sequelize.query<TicketLinha>(
          `SELECT id, "whatsappId" FROM "Tickets" WHERE "contactId" = :fid ORDER BY id`,
          {
            replacements: { fid: f.id },
            type: QueryTypes.SELECT,
            transaction
          }
        );

        const adotar: number[] = [];

        for (const t of ticketsF) {
          const destTicket = await sequelize.query<{ id: number }>(
            `SELECT id FROM "Tickets"
              WHERE "contactId" = :dest AND "companyId" = :companyId
                AND "whatsappId" IS NOT DISTINCT FROM :wpp
              ORDER BY id LIMIT 1`,
            {
              replacements: {
                dest: destino.id,
                companyId,
                wpp: t.whatsappId
              },
              type: QueryTypes.SELECT,
              transaction
            }
          );

          if (!destTicket.length) {
            /*
             * Sem atendimento do contato real naquela conexão: a vaga do índice
             * único (contactId, companyId, whatsappId) está livre, e o ticket é
             * ADOTADO em vez de ter as mensagens movidas.
             */
            adotar.push(t.id);
            continue;
          }

          const dest = destTicket[0].id;

          /*
           * `RETURNING 1` e não o metadata do `sequelize.query`: no Postgres
           * aquele segundo elemento é o objeto de resultado, e `Number(obj)` é
           * NaN — que o `|| 0` transforma num ZERO plausível. A primeira
           * execução real relatou "mensagens movidas: 0" com 117 tickets
           * apagados, o que se lê como "as mensagens foram junto no CASCADE".
           * Elas não foram (conferido: o total da tabela só cresceu), mas o
           * relatório sozinho não distinguia as duas coisas — e é para isso
           * que ele existe.
           */
          const [movidas] = await sequelize.query(
            `UPDATE "Messages" SET "ticketId" = :dest WHERE "ticketId" = :orig
             RETURNING 1`,
            { replacements: { dest, orig: t.id }, transaction }
          );
          msgsMovidas += (movidas as unknown[]).length;

          /*
           * A linha do tempo vai JUNTO: a FK de `TicketEvents` é CASCADE, e
           * apagar o ticket sem repontar destruiria o registro de quem aceitou,
           * transferiu e finalizou.
           */
          await sequelize.query(
            `UPDATE "TicketEvents" SET "ticketId" = :dest WHERE "ticketId" = :orig`,
            { replacements: { dest, orig: t.id }, transaction }
          );

          /*
           * A coluna do Kanban só é transferida quando o destino não tem
           * nenhuma — um card em duas colunas não existe.
           */
          await sequelize.query(
            `INSERT INTO "TicketTags" ("ticketId", "tagId", "createdAt", "updatedAt")
             SELECT :dest, tt."tagId", tt."createdAt", tt."updatedAt"
               FROM "TicketTags" tt
              WHERE tt."ticketId" = :orig
                AND NOT EXISTS (SELECT 1 FROM "TicketTags" d WHERE d."ticketId" = :dest)
              LIMIT 1
             ON CONFLICT DO NOTHING`,
            { replacements: { dest, orig: t.id }, transaction }
          );

          /*
           * `TicketTraking` fica em SET NULL de propósito: repontá-lo daria
           * dois trakings no mesmo ticket, e o Dashboard junta as duas tabelas
           * — o atendimento contaria em dobro.
           */
          await sequelize.query(`DELETE FROM "Tickets" WHERE id = :orig`, {
            replacements: { orig: t.id },
            transaction
          });
          ticketsApagados += 1;
        }

        /*
         * A adoção vem DEPOIS dos DELETEs: os dois disputariam a mesma vaga do
         * índice único se um ticket a fundir e um a adotar caíssem na mesma
         * conexão. É a ordem que derrubou a primeira execução real do
         * `fundirHistoricoDuplicado`.
         */
        for (const id of adotar) {
          await sequelize.query(
            `UPDATE "Tickets" SET "contactId" = :dest WHERE id = :id`,
            { replacements: { dest: destino.id, id }, transaction }
          );
          ticketsAdotados += 1;
        }

        /*
         * As mensagens carregam o contato também, e a FK é CASCADE: sem
         * repontar, o DELETE lá embaixo as levaria junto.
         */
        await sequelize.query(
          `UPDATE "Messages" SET "contactId" = :dest WHERE "contactId" = :fid`,
          { replacements: { dest: destino.id, fid: f.id }, transaction }
        );

        /*
         * Campo personalizado que o destino ainda não tem; o repetido é
         * descartado junto com o contato, porque o do destino é o que a tela
         * já mostra.
         */
        await sequelize.query(
          `UPDATE "ContactCustomFields" c SET "contactId" = :dest
            WHERE c."contactId" = :fid
              AND NOT EXISTS (SELECT 1 FROM "ContactCustomFields" d
                               WHERE d."contactId" = :dest AND d.name = c.name)`,
          { replacements: { dest: destino.id, fid: f.id }, transaction }
        );

        for (const tabela of [
          "Schedules",
          "TicketNotes",
          "FinancialEntries",
          "ServiceOrders",
          "RouletteSpins"
        ]) {
          await sequelize.query(
            `UPDATE "${tabela}" SET "contactId" = :dest WHERE "contactId" = :fid`,
            { replacements: { dest: destino.id, fid: f.id }, transaction }
          );
        }

        /*
         * A ficha do cliente tem índice único por (contactId, name): só migra o
         * campo que o destino ainda não tem. Ela é a memória dividida com o
         * agente de IA, e sobrescrever o que já está lá apagaria o que a equipe
         * fixou.
         */
        await sequelize.query(
          `UPDATE "ContactAgentFields" a SET "contactId" = :dest
            WHERE a."contactId" = :fid
              AND NOT EXISTS (SELECT 1 FROM "ContactAgentFields" d
                               WHERE d."contactId" = :dest AND d.name = a.name)`,
          { replacements: { dest: destino.id, fid: f.id }, transaction }
        );

        if (levarNome && !soDigitos(f.name) && f.name !== destino.name) {
          await sequelize.query(
            `UPDATE "Contacts" SET name = :nome WHERE id = :dest`,
            { replacements: { nome: f.name, dest: destino.id }, transaction }
          );
        }

        await sequelize.query(`DELETE FROM "Contacts" WHERE id = :fid`, {
          replacements: { fid: f.id },
          transaction
        });
      });

      fundidos += 1;
      console.log(
        `  ok ${f.id} "${f.name}" (${f.number}) -> ${destino.id} "${destino.name}" [${camada}]`
      );
    } catch (erro: any) {
      falhas += 1;
      console.error(`  ERRO no contato ${f.id}: ${erro?.message}`);
    }
  }

  console.log(`\n================ RESUMO ================`);
  console.log(`  fundidos:           ${fundidos}`);
  console.log(`  sem contato real:   ${semPar}`);
  console.log(`  ambíguos (pulados): ${ambiguos}`);
  console.log(`  falhas:             ${falhas}`);
  if (!simular) {
    console.log(`  mensagens movidas:  ${msgsMovidas}`);
    console.log(`  tickets apagados:   ${ticketsApagados}`);
    console.log(`  tickets adotados:   ${ticketsAdotados}`);
  }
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
