/*
 * Põe cada atendimento PENDENTE na aba certa, olhando quem respondeu por
 * último: pessoa manda o ticket para **Equipe** (`open`), agente de IA o
 * deixa em **FixIA** (`pending`).
 *
 *   node dist/scripts/reclassificarAtendimentosPorAutoria.js <companyId> [opções]
 *
 *   --simular          não grava nada; classifica tudo e relata
 *   --pausa=N          milissegundos entre um ticket e outro (padrão 150)
 *   --sem-usuario=manter|equipe
 *                      o que fazer quando a pessoa que respondeu NÃO é usuária
 *                      deste CRM (padrão: manter em FixIA — ver abaixo)
 *   --atendente-padrao=<userId>
 *                      manda esses casos para Equipe no nome deste atendente,
 *                      em vez de deixá-los em FixIA
 *   --limite=N         processa no máximo N tickets (para um teste curto)
 *
 * ## Por que existe
 *
 * As abas **FixIA** e **Equipe** separam quem está tocando a conversa, mas o
 * ticket só virava `open` pelo botão Aceitar — e numa operação em que o agente
 * de IA atende primeiro, ninguém aperta Aceitar: a pessoa simplesmente
 * responde. Medido na IBTECH (empresa 9) em 2026-08-19: **643 pendentes e
 * nenhum aberto**, com 744 mensagens de autoria humana nos últimos 7 dias. As
 * duas abas mostravam a mesma coisa.
 *
 * `AssumirTicketAoResponderService` resolve daqui para frente. Este script é o
 * acerto do que já está lá.
 *
 * ## Como se decide "quem respondeu"
 *
 * Pela ÚLTIMA mensagem enviada de cada ticket — é ela que diz quem está com a
 * conversa agora. Se uma pessoa respondeu e depois a IA voltou a responder, a
 * IA reassumiu, e o ticket fica em FixIA.
 *
 * A autoria vem de duas fontes, nesta ordem:
 *
 * 1. **A assinatura no corpo** (`*Jamili Santos*:`), que vale mais do que o
 *    `origin`. O log do agente de IA marca `role: assistant` em tudo que sai da
 *    conta — inclusive no que o ATENDENTE digitou —, e o importador traduz isso
 *    para `origin: "ai"`. Medido na empresa 9: **981 mensagens marcadas como IA
 *    trazem assinatura de pessoa**. Confiar só no `origin` deixaria 275 tickets
 *    de atendente humano parados na aba da IA.
 * 2. **O `origin`**: `user`/`phone` é pessoa, `ai` é o agente.
 *
 * Sem assinatura e sem `origin` (as importações anteriores a 2026-08-07 não têm
 * autoria) o ticket é contado como **indefinido** e NÃO é movido. Não se
 * afirma o que não se sabe — mover às cegas encheria a aba Equipe de conversa
 * que ninguém está tocando.
 *
 * ## Passa pelo `UpdateTicketService`, e por isso é lento de propósito
 *
 * É ele que move o card de aba na tela de todo mundo e dispara
 * `ticket.accepted`, que **pausa o agente de IA** naquele contato — o efeito
 * que se quer, já que a equipe assumiu. São chamadas HTTP a um serviço
 * externo, então há `--pausa` entre uma e outra: 400 tickets de uma vez
 * viraria uma rajada contra o agente.
 *
 * ## O atendente é resolvido pelo NOME da assinatura
 *
 * Ticket em `open` sem `userId` é pior do que parece: a aba Equipe mostra ao
 * atendente só o que é dele (`tickets-manager:showall` é do admin), então ele
 * ficaria **invisível para a equipe inteira** — e os Relatórios contam
 * `userId IS NULL` como "IA", justamente a métrica que se quer proteger.
 *
 * Por isso, quando o nome da assinatura não casa com nenhum usuário da
 * empresa, o padrão é **deixar em FixIA** e listar os nomes no relatório: é
 * melhor um ticket na aba antiga, visível, do que um ticket na aba nova que
 * ninguém enxerga. Criado o login daquela pessoa, rodar de novo o resolve.
 * `--sem-usuario=equipe` força o contrário, para quem preferir.
 *
 * ## Rodar de novo é seguro
 *
 * Só toca em ticket `pending`; o que já foi para `open` sai da consulta na
 * rodada seguinte.
 */
import "../bootstrap";
import http from "http";
import { QueryTypes } from "sequelize";
import sequelize from "../database";
import User from "../models/User";
import UpdateTicketService from "../services/TicketServices/UpdateTicketService";
import { initIO } from "../libs/socket";
import { nomeNaAssinatura } from "../helpers/backupDeConversas";
import { semAcento } from "../helpers/buscaSemAcento";

const argumentos = process.argv.slice(2);
const companyId = Number(argumentos[0]);

const opcao = (nome: string, padrao = ""): string => {
  const achado = argumentos.find(a => a.startsWith(`--${nome}=`));
  return achado ? achado.split("=").slice(1).join("=") : padrao;
};

const simular = argumentos.includes("--simular");
const pausaMs = Number(opcao("pausa", "150"));
const semUsuario = opcao("sem-usuario", "manter");
const limite = Number(opcao("limite", "0"));

/**
 * Para quem vão os atendimentos cuja pessoa não é usuária deste CRM.
 *
 * Sem isto eles ficam em FixIA (o padrão), porque ticket em Equipe sem
 * `userId` é invisível para a equipe. Mas quando aquelas pessoas já saíram —
 * o histórico da IBTECH tem Camila, Inara e CAYSTON, que nunca tiveram login —
 * a conversa precisa de um dono vivo, e a escolha é de quem opera, não do
 * script. Recebe um id de usuário, conferido contra a empresa antes de usar.
 */
const atendentePadrao = Number(opcao("atendente-padrao", "0")) || null;

/**
 * Como se escolhe o dono do atendimento.
 *
 * - `ultima-resposta` (padrão): olha só a ÚLTIMA mensagem enviada. Responde
 *   "quem está com a conversa agora" — se a pessoa respondeu e depois a IA
 *   voltou a responder, a IA reassumiu.
 * - `ultimo-usuario`: procura no histórico inteiro a última mensagem de um
 *   USUÁRIO deste CRM, e o ticket é dele. Responde "de quem é este lead".
 *
 * Os dois são legítimos e discordam de propósito. O segundo existe porque
 * estes atendimentos vieram de outro sistema: a IA respondeu por último em
 * quase todos, mas o lead é de quem o vinha tratando — e é essa pessoa que
 * precisa vê-lo na aba dela. Decisão do Fabio em 2026-08-19.
 */
const criterio = opcao("criterio", "ultima-resposta");

if (!companyId) {
  console.error(
    "uso: node dist/scripts/reclassificarAtendimentosPorAutoria.js <companyId> [--simular]"
  );
  process.exit(1);
}

const esperar = (ms: number) =>
  new Promise(resolve => setTimeout(resolve, ms));

/** A chave de comparação de nome: sem acento, sem caixa, sem espaço sobrando. */
const chaveDoNome = (nome: string): string =>
  semAcento(String(nome || "").trim()).replace(/\s+/g, " ");

interface LinhaDoTicket {
  ticketId: number;
  status: string;
  userId: number | null;
  body: string | null;
  origin: string | null;
}

type Quem = "pessoa" | "ia" | "indefinido";

const quemRespondeu = (linha: LinhaDoTicket): Quem => {
  // A assinatura vale mais que o `origin`: o log do agente chama de
  // "assistant" tudo que sai da conta, inclusive o que a pessoa digitou.
  if (nomeNaAssinatura(linha.body || "")) return "pessoa";
  if (linha.origin === "user" || linha.origin === "phone") return "pessoa";
  if (linha.origin === "ai") return "ia";
  return "indefinido";
};

const executar = async (): Promise<void> => {
  console.log(
    `\n=== reclassificar atendimentos por autoria — empresa ${companyId} ===`
  );
  if (simular) console.log("    [SIMULAÇÃO] nada será gravado\n");

  const usuarios = await User.findAll({
    where: { companyId },
    attributes: ["id", "name"]
  });
  const porNome = new Map<string, number>();
  usuarios.forEach(u => porNome.set(chaveDoNome(u.name), u.id));
  console.log(`usuários da empresa: ${usuarios.length}`);

  // Id conferido contra a EMPRESA, não só contra a tabela: um id de outra
  // empresa gravaria como atendente alguém que nem enxerga esses tickets.
  if (atendentePadrao) {
    const dono = usuarios.find(u => u.id === atendentePadrao);
    if (!dono) {
      throw new Error(
        `--atendente-padrao=${atendentePadrao} não é usuário da empresa ${companyId}`
      );
    }
    console.log(`sem usuário na assinatura -> ${dono.name} (id ${dono.id})`);
  }

  // A última mensagem ENVIADA de cada ticket pendente. `DISTINCT ON` resolve
  // isso numa consulta só; um findAll por ticket seriam centenas de idas ao
  // banco para a mesma resposta.
  const linhas = await sequelize.query<LinhaDoTicket>(
    criterio === "ultimo-usuario"
      ? /*
         * O dono é o último USUÁRIO deste CRM que respondeu, em qualquer ponto
         * da conversa — não importa quantas vezes a IA falou depois dele. O
         * `m."userId" IS NOT NULL` é o filtro: só mensagem com atendente
         * identificado entra, e ticket que nenhum usuário tocou simplesmente
         * não aparece no resultado.
         */
        `
        SELECT DISTINCT ON (t.id)
               t.id AS "ticketId", t.status, m."userId", m.body, m.origin
          FROM "Tickets" t
          JOIN "Messages" m ON m."ticketId" = t.id AND m."fromMe"
                           AND m."userId" IS NOT NULL
         WHERE t."companyId" = :companyId
           AND t.status = 'pending'
         ORDER BY t.id, m."createdAt" DESC
        `
      : `
        SELECT DISTINCT ON (t.id)
               t.id AS "ticketId", t.status, t."userId", m.body, m.origin
          FROM "Tickets" t
          JOIN "Messages" m ON m."ticketId" = t.id AND m."fromMe"
         WHERE t."companyId" = :companyId
           AND t.status = 'pending'
         ORDER BY t.id, m."createdAt" DESC
        `,
    { replacements: { companyId }, type: QueryTypes.SELECT }
  );

  console.log(`critério: ${criterio}`);
  console.log(
    criterio === "ultimo-usuario"
      ? `pendentes que algum atendente já respondeu: ${linhas.length}\n`
      : `pendentes com alguma resposta: ${linhas.length}\n`
  );

  const paraMover: Array<{ linha: LinhaDoTicket; userId: number | null; nome: string | null }> = [];
  const contagem = { pessoa: 0, ia: 0, indefinido: 0 };
  const semCadastro = new Map<string, number>();

  linhas.forEach(linha => {
    /*
     * No critério `ultimo-usuario` a consulta já devolveu SÓ mensagem de
     * atendente identificado: não há o que classificar, e o dono é aquele
     * `userId`. Passar isso pelo `quemRespondeu` seria pedir à assinatura no
     * corpo uma resposta que o vínculo no banco já deu — e a assinatura erra
     * mais, porque nem toda resposta pelo painel leva nome no texto.
     */
    if (criterio === "ultimo-usuario") {
      contagem.pessoa += 1;
      paraMover.push({ linha, userId: linha.userId, nome: null });
      return;
    }

    const quem = quemRespondeu(linha);
    contagem[quem] += 1;
    if (quem !== "pessoa") return;

    const nome = nomeNaAssinatura(linha.body || "");
    const userId = nome ? porNome.get(chaveDoNome(nome)) ?? null : linha.userId;

    if (!userId) {
      const rotulo = nome || "(sem nome na assinatura)";
      semCadastro.set(rotulo, (semCadastro.get(rotulo) || 0) + 1);
      if (!atendentePadrao && semUsuario !== "equipe") return;
    }

    paraMover.push({ linha, userId: userId ?? atendentePadrao, nome });
  });

  console.log("classificação da última resposta:");
  console.log(`  pessoa:     ${contagem.pessoa}`);
  console.log(`  IA:         ${contagem.ia}   (ficam em FixIA)`);
  console.log(`  indefinido: ${contagem.indefinido}   (ficam em FixIA)`);

  if (semCadastro.size) {
    console.log(
      `\npessoas que responderam mas NÃO são usuárias deste CRM` +
        `${semUsuario === "equipe" ? " (movidas mesmo assim, sem atendente)" : " (mantidas em FixIA)"}:`
    );
    [...semCadastro.entries()]
      .sort((a, b) => b[1] - a[1])
      .forEach(([nome, qtd]) => console.log(`  ${nome}: ${qtd}`));
  }

  const fila = limite > 0 ? paraMover.slice(0, limite) : paraMover;
  console.log(`\na mover para Equipe: ${fila.length}`);
  if (limite > 0 && paraMover.length > fila.length) {
    console.log(`  (--limite=${limite}: ${paraMover.length - fila.length} ficaram de fora)`);
  }

  if (simular) {
    const nomePorId = new Map<number, string>();
    usuarios.forEach(u => nomePorId.set(u.id, u.name));

    const porAtendente = new Map<string, number>();
    fila.forEach(({ userId, nome }) => {
      const rotulo = userId
        ? `${nomePorId.get(userId) || `userId ${userId}`}${nome && nome !== nomePorId.get(userId) ? ` (assinou "${nome}")` : ""}`
        : `${nome || "?"} -> (nenhum atendente)`;
      porAtendente.set(rotulo, (porAtendente.get(rotulo) || 0) + 1);
    });
    console.log("\npor atendente:");
    [...porAtendente.entries()]
      .sort((a, b) => b[1] - a[1])
      .forEach(([r, q]) => console.log(`  ${r}: ${q}`));
    console.log("\n[SIMULAÇÃO] nada foi gravado.");
    return;
  }

  /*
   * O `UpdateTicketService` chama `getIO()` logo no começo, e num script não
   * há socket.io: ele lançava "Socket IO not initialized" a cada ticket. Um
   * servidor HTTP que nunca escuta em porta nenhuma satisfaz o `initIO` sem
   * abrir nada.
   *
   * **Os emits caem no vazio, e isso é esperado**: não há adapter de Redis,
   * então o socket é local ao processo e os clientes estão conectados ao
   * servidor de verdade. O banco e o webhook do agente ficam corretos; quem
   * estiver com a tela aberta vê os cards mudarem de aba só no F5. É o preço
   * aceitável de uma migração feita uma vez.
   */
  initIO(http.createServer());

  let movidos = 0;
  let falhas = 0;

  for (const { linha, userId } of fila) {
    try {
      /*
       * O `UpdateTicketService` ENGOLE o próprio erro: loga e devolve
       * `undefined`. Sem conferir o retorno, este laço contava como movido
       * um ticket que não saiu do lugar — e foi exatamente o que relatou
       * "3 movidos, 0 falhas" enquanto os três seguiam pendentes no banco.
       */
      const resultado = await UpdateTicketService({
        ticketData: { status: "open", userId },
        ticketId: linha.ticketId,
        companyId
      });

      if (resultado?.ticket?.status === "open") {
        movidos += 1;
      } else {
        falhas += 1;
        console.error(
          `  ticket ${linha.ticketId}: não mudou de status (veja o ERROR do UpdateTicketService acima)`
        );
      }
    } catch (erro: any) {
      falhas += 1;
      console.error(`  ticket ${linha.ticketId}: ${erro?.message}`);
    }
    if (movidos % 25 === 0 && movidos) {
      process.stdout.write(`  ${movidos}/${fila.length}\r`);
    }
    await esperar(pausaMs);
  }

  console.log(`\n================ RESUMO ================`);
  console.log(`  movidos para Equipe: ${movidos}`);
  console.log(`  falhas:              ${falhas}`);
  console.log(`  mantidos em FixIA:   ${contagem.ia + contagem.indefinido}`);
};

/*
 * `process.exit` explícito, como no importador: o pool do Sequelize deixa
 * handles abertos e o processo não termina sozinho. Pendurado assim, o Node
 * também não descarrega o buffer do stdout quando a saída é um pipe — o
 * script parece travado sem ter imprimido nada, embora o trabalho já esteja
 * feito. Foi exatamente o que aconteceu na primeira tentativa.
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
