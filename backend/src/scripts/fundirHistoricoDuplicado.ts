/*
 * Junta num atendimento só a conversa que a recriação de uma conexão partiu
 * em dois.
 *
 *   node dist/scripts/fundirHistoricoDuplicado.js <companyId> [opções]
 *
 *   --modo=importado     (padrão) ticket criado pela importação do histórico
 *                        -> atendimento real do contato
 *   --modo=orfao         ticket ÓRFÃO (conexão apagada) -> atendimento que
 *                        está na conexão viva
 *   --simular            não grava nada; decide tudo e relata
 *   --marcar-importado   marca as mensagens movidas com `importedHistory`,
 *                        mantendo-as fora de Relatórios e Dashboard
 *   --limite=N           processa no máximo N contatos (teste curto)
 *
 * ## Por que existe
 *
 * Reconectar a Coexistência (offboard + Embedded Signup novo) grava uma linha
 * NOVA em `Whatsapps`: o número é o mesmo, o id não. Os atendimentos antigos
 * apontam para o id que morreu — `Tickets.whatsappId` é `SET NULL`, então eles
 * viram órfãos —, e a conversa do contato passa a viver em dois cards. Como
 * `ListMessagesService` filtra por `ticketId`, quem abre o atendimento do
 * cliente **não vê** a metade que ficou no outro.
 *
 * São **dois** estragos, com causas diferentes, e daí os dois modos:
 *
 * - **`importado`**: `HandleHistorySync.acharOuCriarTicket` procurava o ticket
 *   escopado por `whatsappId: whatsapp.id`, não achava o real e criava um
 *   SEGUNDO atendimento. Corrigido no serviço em 2026-08-24.
 * - **`orfao`**: o atendimento antigo ficou sem conexão e um novo nasceu na
 *   conexão viva. Aqui ninguém errou — é o efeito da conexão recriada —, mas
 *   o resultado na tela é o mesmo.
 *
 * ## `importedHistory` NÃO serve para achar o segundo caso
 *
 * `FindOrCreateTicketService` faz `importedHistory: false` quando chega
 * mensagem nova, então o ticket criado pela importação **deixa de parecer
 * importado** assim que o cliente escreve. Medir por essa coluna cega
 * justamente os casos ativos: depois de o modo `importado` zerar na empresa
 * 10, sobravam **126 contatos** partidos que aquele filtro não enxergava.
 * O modo `orfao` mede por `whatsappId` (na conexão x nulo), que não muda
 * sozinho.
 *
 * ## O que ele NÃO funde
 *
 * Só junta o que a correção do serviço juntaria, e a régua é a mesma:
 *
 * 1. destino na **mesma conexão** da origem;
 * 2. destino em conexão com o **mesmo `officialPhoneNumberId`** (id antigo);
 * 3. destino/origem **órfão**, e só onde a empresa tem uma conexão só.
 *
 * Fora disso, **pula**. Medido em 2026-08-24: na empresa 21 os 13 pares têm um
 * lado no Varejo e o outro no Atacado — são NÚMEROS DIFERENTES, separação
 * legítima, e fundir estragaria a conversa.
 *
 * ## O destino não é tocado, exceto para ser adotado
 *
 * Status, `unreadMessages`, `lastMessage` e **`updatedAt`** ficam como estão:
 * a lista de atendimentos ordena por `updatedAt`, e mexer nele faria centenas
 * de conversas antigas pularem para o topo. Por isso tudo aqui é SQL cru, que
 * não carimba `updatedAt` sozinho.
 */
import "../bootstrap";
import { QueryTypes, Transaction } from "sequelize";
import sequelize from "../database";

type Modo = "importado" | "orfao";

const argumentos = process.argv.slice(2);
const empresa = Number(argumentos[0]);
const simular = argumentos.includes("--simular");
const marcarImportado = argumentos.includes("--marcar-importado");
const limite = Number(
  (argumentos.find(a => a.startsWith("--limite=")) || "").split("=")[1] || 0
);
const modo = ((argumentos.find(a => a.startsWith("--modo=")) || "").split(
  "="
)[1] || "importado") as Modo;

if (!Number.isInteger(empresa) || empresa <= 0) {
  console.error(
    "Uso: node dist/scripts/fundirHistoricoDuplicado.js <companyId> [--modo=importado|orfao] [--simular] [--marcar-importado] [--limite=N]"
  );
  process.exit(1);
}

if (modo !== "importado" && modo !== "orfao") {
  console.error(`Modo desconhecido: "${modo}". Use importado ou orfao.`);
  process.exit(1);
}

interface Par {
  contato: string;
  origemId: number;
  origemWpp: number | null;
  origemStatus: string;
  destId: number;
  destWpp: number | null;
  msgs: number;
  msgsDepois: number;
  eventos: number;
  colunaOrigem: number | null;
  colunaNome: string | null;
  destTemColuna: boolean;
}

interface Conexao {
  id: number;
  officialPhoneNumberId: string | null;
}

/*
 * Os dois modos diferem só em QUEM é a origem e QUEM é o destino; o resto do
 * SELECT (contagem de mensagens, eventos, coluna de Kanban) é o mesmo. Duas
 * consultas separadas divergiriam justamente nas contagens que o relatório
 * mostra antes de alguém autorizar a escrita.
 */
const consultaDosPares = (m: Modo): string => {
  const [ondeOrigem, ondeDestino] =
    m === "importado"
      ? [`"importedHistory"`, `NOT "importedHistory"`]
      : [`"whatsappId" IS NULL`, `"whatsappId" IS NOT NULL`];

  return `
    WITH origem AS (
      SELECT id, "contactId", "whatsappId", status
      FROM "Tickets"
      WHERE "companyId" = :empresa AND ${ondeOrigem}
    ), destino AS (
      SELECT DISTINCT ON ("contactId")
             "contactId", id, "whatsappId", "createdAt"
      FROM "Tickets"
      WHERE "companyId" = :empresa AND ${ondeDestino}
      ORDER BY "contactId", id DESC
    )
    SELECT c.name          AS contato,
           o.id            AS "origemId",
           o."whatsappId"  AS "origemWpp",
           o.status        AS "origemStatus",
           d.id            AS "destId",
           d."whatsappId"  AS "destWpp",
           (SELECT count(*) FROM "Messages" m WHERE m."ticketId" = o.id) AS msgs,
           (SELECT count(*) FROM "Messages" m
              WHERE m."ticketId" = o.id AND m."createdAt" >= d."createdAt") AS "msgsDepois",
           (SELECT count(*) FROM "TicketEvents" e WHERE e."ticketId" = o.id) AS eventos,
           (SELECT tt."tagId" FROM "TicketTags" tt JOIN "Tags" tg ON tg.id = tt."tagId"
              WHERE tt."ticketId" = o.id AND tg.kanban = 1 LIMIT 1) AS "colunaOrigem",
           (SELECT tg.name FROM "TicketTags" tt JOIN "Tags" tg ON tg.id = tt."tagId"
              WHERE tt."ticketId" = o.id AND tg.kanban = 1 LIMIT 1) AS "colunaNome",
           EXISTS (SELECT 1 FROM "TicketTags" tt JOIN "Tags" tg ON tg.id = tt."tagId"
              WHERE tt."ticketId" = d.id AND tg.kanban = 1) AS "destTemColuna"
    FROM origem o
    JOIN destino d ON d."contactId" = o."contactId"
    JOIN "Contacts" c ON c.id = o."contactId"
    ORDER BY o.id`;
};

const executar = async (): Promise<void> => {
  const conexoes = await sequelize.query<Conexao>(
    `SELECT id, "officialPhoneNumberId" FROM "Whatsapps" WHERE "companyId" = :empresa`,
    { type: QueryTypes.SELECT, replacements: { empresa } }
  );
  const numeroDaConexao = new Map<number, string | null>(
    conexoes.map(c => [Number(c.id), c.officialPhoneNumberId])
  );
  const umaConexaoSo = conexoes.length <= 1;

  const pares = await sequelize.query<Par>(consultaDosPares(modo), {
    type: QueryTypes.SELECT,
    replacements: { empresa }
  });

  console.log(
    `Empresa ${empresa} | modo=${modo} | ${conexoes.length} conexao(oes) | ${pares.length} par(es) de conversa partida.`
  );
  if (simular) console.log(">>> SIMULACAO - nada sera gravado.\n");

  const podeFundir = (par: Par): string | null => {
    const orig = Number(par.origemWpp);
    const dest = Number(par.destWpp);
    if (par.origemWpp !== null && par.destWpp !== null) {
      if (orig === dest) return null;
      const numOrig = numeroDaConexao.get(orig);
      const numDest = numeroDaConexao.get(dest);
      if (numOrig && numDest && numOrig === numDest) return null;
      return `numeros diferentes (conexao ${par.origemWpp} x ${par.destWpp})`;
    }
    // Um dos lados é órfão: ele não guarda por qual número passou.
    if (!umaConexaoSo) {
      return `um lado orfao e a empresa tem ${conexoes.length} conexoes - seria palpite`;
    }
    return null;
  };

  let fundidos = 0;
  let movidas = 0;
  let movidasDepois = 0;
  let eventosMovidos = 0;
  let colunasTransferidas = 0;
  let apagados = 0;
  const porStatus = new Map<string, number>();
  const pulados: string[] = [];

  for (const par of pares) {
    if (limite && fundidos >= limite) break;

    const motivo = podeFundir(par);
    if (motivo) {
      pulados.push(`  ticket ${par.origemId} (${par.contato}): ${motivo}`);
      continue;
    }

    const adota = par.destWpp === null && par.origemWpp !== null;
    const transfereColuna = !!par.colunaOrigem && !par.destTemColuna;

    console.log(
      `${simular ? "[simulado] " : ""}ticket ${par.origemId} (${par.origemStatus}) -> ${par.destId} ` +
        `(${par.contato}): ${par.msgs} mensagem(ns)` +
        `${Number(par.msgsDepois) > 0 ? `, ${par.msgsDepois} apos a abertura` : ""}` +
        `${Number(par.eventos) > 0 ? `, ${par.eventos} evento(s)` : ""}` +
        `${transfereColuna ? `, coluna "${par.colunaNome}" transferida` : ""}` +
        `${adota ? `, destino adotado pela conexao ${par.origemWpp}` : ""}`
    );

    fundidos++;
    movidas += Number(par.msgs);
    movidasDepois += Number(par.msgsDepois);
    eventosMovidos += Number(par.eventos);
    if (transfereColuna) colunasTransferidas++;
    porStatus.set(
      par.origemStatus,
      (porStatus.get(par.origemStatus) || 0) + 1
    );

    if (simular) continue;

    /*
     * Uma transação por contato: uma conversa problemática não pode desfazer
     * as que já foram juntadas nem deixar mensagem órfã de ticket apagado.
     */
    await sequelize.transaction(async (transaction: Transaction) => {
      await sequelize.query(
        marcarImportado
          ? `UPDATE "Messages" SET "ticketId" = :dest, "importedHistory" = true WHERE "ticketId" = :orig`
          : `UPDATE "Messages" SET "ticketId" = :dest WHERE "ticketId" = :orig`,
        { replacements: { dest: par.destId, orig: par.origemId }, transaction }
      );

      /*
       * A linha do tempo vai JUNTO, e não é detalhe: a FK de `TicketEvents` é
       * CASCADE, então apagar a origem sem repontar destruiria o registro de
       * quem aceitou, transferiu e finalizou — que é justamente o que se
       * procura quando alguém pergunta por que o atendimento está daquele
       * jeito.
       */
      await sequelize.query(
        `UPDATE "TicketEvents" SET "ticketId" = :dest WHERE "ticketId" = :orig`,
        { replacements: { dest: par.destId, orig: par.origemId }, transaction }
      );

      /*
       * A coluna do Kanban só é transferida quando o destino não tem nenhuma.
       * Conferido em 2026-08-24: nos 126 pares da empresa 10 não existe UM
       * caso de colunas diferentes dos dois lados, então não há "qual vence"
       * a decidir. As demais etiquetas (IA Pausada, Lead Morno/Quente/Frio)
       * ficam para trás de propósito: são estado que envelheceu num ticket
       * parado, e o destino já carrega as dele.
       */
      if (transfereColuna) {
        await sequelize.query(
          `INSERT INTO "TicketTags" ("ticketId", "tagId", "createdAt", "updatedAt")
           VALUES (:dest, :tag, now(), now())
           ON CONFLICT DO NOTHING`,
          {
            replacements: { dest: par.destId, tag: par.colunaOrigem },
            transaction
          }
        );
      }

      /*
       * APAGAR VEM ANTES DE ADOTAR, e a ordem não é estética.
       *
       * `Tickets` tem `UNIQUE (contactId, companyId, whatsappId)`: o contato
       * só pode ter UM atendimento por conexão. Adotar antes de apagar esbarra
       * no índice e a transação inteira volta atrás — foi o que aconteceu na
       * primeira execução real, em 2026-08-24.
       *
       * O que sobra pendurado na origem e morre no CASCADE são as etiquetas
       * envelhecidas. `TicketTraking` é SET NULL e fica inerte, de propósito:
       * repontá-lo daria DOIS trakings no mesmo ticket, e o Dashboard junta
       * `Tickets` com `TicketTraking` — o atendimento contaria em dobro.
       */
      await sequelize.query(`DELETE FROM "Tickets" WHERE id = :orig`, {
        replacements: { orig: par.origemId },
        transaction
      });

      if (adota) {
        await sequelize.query(
          `UPDATE "Tickets" SET "whatsappId" = :wpp WHERE id = :dest AND "whatsappId" IS NULL`,
          {
            replacements: { wpp: par.origemWpp, dest: par.destId },
            transaction
          }
        );
      }
    });
    apagados++;
  }

  console.log("\n--- resumo ---");
  console.log(`Conversas juntadas .......... ${fundidos}`);
  console.log(`Mensagens movidas ........... ${movidas}`);
  console.log(`  delas, apos a abertura .... ${movidasDepois}`);
  console.log(`Eventos de linha do tempo ... ${eventosMovidos}`);
  console.log(`Colunas de Kanban transferidas ${colunasTransferidas}`);
  console.log(`Tickets de origem apagados .. ${apagados}`);
  console.log(`Pulados ..................... ${pulados.length}`);

  if (porStatus.size) {
    const detalhe = [...porStatus.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([s, n]) => `${s}=${n}`)
      .join(" ");
    console.log(`Situacao das origens ........ ${detalhe}`);
  }

  if (pulados.length) {
    console.log("\nPulados (e por que):");
    pulados.forEach(linha => console.log(linha));
  }

  if (movidasDepois > 0 && !marcarImportado) {
    console.log(
      `\nATENCAO: ${movidasDepois} mensagem(ns) sao posteriores a abertura do ticket de\n` +
        `destino, entao passam a contar em Relatorios e Dashboard (a guarda de data\n` +
        `nao as exclui). Use --marcar-importado para mante-las fora.`
    );
  }
};

/*
 * `process.exit` explícito: o pool do Sequelize segura o processo, e o Node
 * não descarrega o stdout num pipe — o script pareceria travado com o
 * trabalho já feito.
 */
executar()
  .then(async () => {
    await sequelize.close();
    process.exit(0);
  })
  .catch(async erro => {
    console.error(erro);
    try {
      await sequelize.close();
    } catch (falha) {
      /* já fechou */
    }
    process.exit(1);
  });
