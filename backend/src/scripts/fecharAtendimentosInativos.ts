/*
 * Encerra atendimentos parados, que ninguém vai retomar.
 *
 *   node dist/scripts/fecharAtendimentosInativos.js <companyId> [opções]
 *
 *   --horas=N        parado há mais de N horas (padrão 48)
 *   --status=pending status a varrer (padrão `pending`; aceita `open`)
 *   --sem-dono       só os que NENHUM atendente respondeu (recomendado)
 *   --simular        não grava nada; conta tudo e relata
 *   --pausa=N        milissegundos entre um e outro (padrão 120)
 *
 * ## Por que o FixIA acumula
 *
 * O job `ClosedAllOpenTickets` só varre `status: "open"` — **nunca fecha
 * `pending`** — e depende de `Whatsapps.expiresTicket`, que está **0 em todas
 * as conexões** desta VPS, ou seja, desligado. Resultado: o que cai na aba
 * FixIA fica lá para sempre, até alguém fechar à mão. Medido na IBTECH em
 * 2026-08-19: 211 pendentes, 121 sem movimento havia mais de 2 dias e 66 havia
 * mais de 5.
 *
 * O que enche a fila não é cliente esperando resposta. Lendo as últimas
 * mensagens: *"Ta bom vou compra outra muita obrigada"*, *"Ok, obrigado"*,
 * *"Deus abençoe"*, *"Tranquilo"* — são **conversas encerradas que ninguém
 * fechou**. O critério "o cliente falou por último" as conta como pendentes, e
 * é por isso que a régua aqui é INATIVIDADE, não quem falou por último.
 *
 * ## Fechar aqui não fala com o cliente
 *
 * `UpdateTicketService` envia `complationMessage` e a pesquisa de satisfação ao
 * encerrar. Nesta conexão os dois estão **vazios** e `userRating` está
 * `disabled` — conferido antes de rodar, e confirmado na prática: os 109
 * encerramentos que a equipe fez pela tela naquele dia geraram **zero**
 * mensagens. **Confira isso de novo antes de rodar em outra empresa**: com
 * `complationMessage` preenchido, isto vira um disparo em massa.
 *
 * ## E não perde nada
 *
 * Cliente que voltar a escrever reabre o atendimento em `pending`
 * (`FindOrCreateTicketService`), com a conversa inteira preservada. Fechar aqui
 * tira da fila, não do histórico. E `ticket.closed` **retoma o agente de IA**,
 * que é o certo: sem ninguém tratando, quem deve atender de novo é ele.
 *
 * ## `--sem-dono` existe porque as duas coisas são diferentes
 *
 * Atendimento que um atendente já respondeu é dele, mesmo parado: o lugar dele
 * é a aba Equipe, com dono — não o arquivo. Quem trata disso é o
 * `reclassificarAtendimentosPorAutoria --criterio=ultimo-usuario`. Este script
 * cuida do resto: o que só a IA tocou e esfriou.
 */
import "../bootstrap";
import http from "http";
import { QueryTypes } from "sequelize";
import sequelize from "../database";
import Whatsapp from "../models/Whatsapp";
import UpdateTicketService from "../services/TicketServices/UpdateTicketService";
import { initIO } from "../libs/socket";

const argumentos = process.argv.slice(2);
const companyId = Number(argumentos[0]);

const opcao = (nome: string, padrao = ""): string => {
  const achado = argumentos.find(a => a.startsWith(`--${nome}=`));
  return achado ? achado.split("=").slice(1).join("=") : padrao;
};

const horas = Number(opcao("horas", "48"));
const status = opcao("status", "pending");
const semDono = argumentos.includes("--sem-dono");
const simular = argumentos.includes("--simular");
const pausaMs = Number(opcao("pausa", "120"));

if (!companyId) {
  console.error(
    "uso: node dist/scripts/fecharAtendimentosInativos.js <companyId> [--horas=48] [--sem-dono] [--simular]"
  );
  process.exit(1);
}

const esperar = (ms: number) => new Promise(r => setTimeout(r, ms));

const executar = async (): Promise<void> => {
  console.log(`\n=== fechar atendimentos inativos — empresa ${companyId} ===`);
  console.log(`  status: ${status} | parados há mais de ${horas}h${semDono ? " | só os que nenhum atendente respondeu" : ""}`);
  if (simular) console.log("  [SIMULAÇÃO] nada será gravado");

  /*
   * A trava de segurança: com mensagem de encerramento configurada, fechar em
   * massa vira disparo em massa. Melhor abortar e obrigar alguém a decidir do
   * que descobrir isso pelo WhatsApp de 200 clientes.
   */
  const conexoes = await Whatsapp.findAll({
    where: { companyId },
    attributes: ["id", "name", "complationMessage", "ratingMessage"]
  });
  const falantes = conexoes.filter(
    w => (w.complationMessage || "").trim() || (w.ratingMessage || "").trim()
  );
  if (falantes.length) {
    throw new Error(
      `conexão com mensagem de encerramento/avaliação preenchida (${falantes
        .map(w => w.name)
        .join(", ")}): fechar em massa mandaria essa mensagem a cada cliente. ` +
        `Esvazie o campo ou feche esses atendimentos pela tela.`
    );
  }
  console.log("  conexões sem mensagem de encerramento: fechar não fala com o cliente\n");

  const linhas = await sequelize.query<{ ticketId: number }>(
    `
    SELECT t.id AS "ticketId"
      FROM "Tickets" t
      JOIN (SELECT "ticketId", max("createdAt") AS ultima
              FROM "Messages" GROUP BY "ticketId") mv ON mv."ticketId" = t.id
     WHERE t."companyId" = :companyId
       AND t.status = :status
       AND mv.ultima < now() - (:horas || ' hours')::interval
       ${
         semDono
           ? `AND NOT EXISTS (SELECT 1 FROM "Messages" m
                               WHERE m."ticketId" = t.id AND m."fromMe"
                                 AND m."userId" IS NOT NULL)`
           : ""
       }
     ORDER BY t.id
    `,
    {
      replacements: { companyId, status, horas: String(horas) },
      type: QueryTypes.SELECT
    }
  );

  console.log(`a fechar: ${linhas.length}`);
  if (simular) {
    console.log("\n[SIMULAÇÃO] nada foi gravado.");
    return;
  }
  if (!linhas.length) return;

  // Ver `reclassificarAtendimentosPorAutoria` para por que o socket precisa ser
  // inicializado aqui e por que os emits não alcançam as telas abertas.
  initIO(http.createServer());

  let fechados = 0;
  let falhas = 0;

  for (const { ticketId } of linhas) {
    try {
      const resultado = await UpdateTicketService({
        ticketData: { status: "closed" },
        ticketId,
        companyId
      });
      // O serviço engole o próprio erro e devolve `undefined`; sem conferir o
      // retorno, o relatório mentiria.
      if (resultado?.ticket?.status === "closed") fechados += 1;
      else {
        falhas += 1;
        console.error(`  ticket ${ticketId}: não fechou`);
      }
    } catch (erro: any) {
      falhas += 1;
      console.error(`  ticket ${ticketId}: ${erro?.message}`);
    }
    if (fechados % 25 === 0 && fechados) {
      process.stdout.write(`  ${fechados}/${linhas.length}\r`);
    }
    await esperar(pausaMs);
  }

  console.log(`\n================ RESUMO ================`);
  console.log(`  fechados: ${fechados}`);
  console.log(`  falhas:   ${falhas}`);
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
