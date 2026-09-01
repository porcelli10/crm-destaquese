/*
 * Etiqueta como **Orgânico** os atendimentos que já existem e nunca tiveram
 * origem detectada.
 *
 *   node dist/scripts/marcarLeadsOrganicos.js <companyId> [opções]
 *
 *   --dias=N     quantos dias para trás (padrão 10)
 *   --simular    não grava nada; conta tudo e relata
 *
 * ## Por que ele existe
 *
 * A etiqueta "Orgânico" era aplicada pelo agente de IA, por `/api/tags/add`, e
 * a decisão de mandá-la morava no PROMPT — não em código. Ela parou em
 * 2026-08-21 às 17:39 sem nada quebrar: bastou alguém editar o prompt. As
 * irmãs ("Meta", "Google - <campanha>") continuaram sendo aplicadas, o que
 * torna o buraco quase invisível.
 *
 * O caminho ao vivo passou para o CRM em 2026-08-31
 * (`MarcarLeadOrganicoService`, nos cinco webhooks). Este script cobre a
 * janela em que ninguém marcou.
 *
 * ## A data da etiqueta é a de HOJE, e isso não tem conserto
 *
 * `TicketTags.createdAt` recebe o instante da gravação, então um atendimento
 * de 22/08 fica com a etiqueta carimbada hoje. É o preço de preencher o
 * passado, foi decidido sabendo disso, e é a razão de o padrão ser uma janela
 * curta em vez do histórico inteiro: quanto mais para trás, maior a distorção
 * entre "quando o lead entrou" e "quando alguém disse que ele era orgânico".
 *
 * Quem quiser medir origem por período deve usar `TicketOrigins` e
 * `TicketReferrals`, que guardam a data certa — a etiqueta é para a tela.
 *
 * ## A régua é a mesma do caminho ao vivo
 *
 * Sem `TicketReferrals` **e** sem `TicketOrigins`. Um lead do Google vem por
 * marcador e não é orgânico; contá-lo aqui faria a etiqueta deixar de separar
 * o que ela existe para separar.
 *
 * `importedHistory` fica de fora: aquele atendimento não nasceu de um lead, e
 * chamá-lo de orgânico inventaria uma aquisição que nunca houve.
 *
 * ## Sem a etiqueta cadastrada, ele recusa
 *
 * E **não a cria**. Criar uma etiqueta em nome do admin, num script de linha de
 * comando, é o tipo de efeito que ninguém vai ligar a este comando depois.
 */
import "../bootstrap";
import { QueryTypes } from "sequelize";
import sequelize from "../database";
import { acharEtiquetaOrganico } from "../services/LeadOriginServices/MarcarLeadOrganicoService";
import { marcadoresPendentes } from "../services/LeadOriginServices/cacheDeSugestoes";
import { expressaoDoMarcador } from "../helpers/marcadorDeOrigem";

const argumentos = process.argv.slice(2);
const companyId = Number(argumentos[0]);

const opcao = (nome: string, padrao = ""): string => {
  const achado = argumentos.find(a => a.startsWith(`--${nome}=`));
  return achado ? achado.split("=").slice(1).join("=") : padrao;
};

const dias = Number(opcao("dias", "10"));
const simular = argumentos.includes("--simular");

if (!companyId || !Number.isFinite(dias) || dias <= 0) {
  console.error(
    "uso: node dist/scripts/marcarLeadsOrganicos.js <companyId> [--dias=10] [--simular]"
  );
  process.exit(1);
}

const executar = async (): Promise<void> => {
  console.log(`\n=== marcar leads orgânicos — empresa ${companyId} ===`);
  console.log(`  janela: últimos ${dias} dias`);
  if (simular) console.log("  [SIMULAÇÃO] nada será gravado");

  const etiqueta = await acharEtiquetaOrganico(companyId);
  if (!etiqueta) {
    throw new Error(
      `a empresa ${companyId} não tem uma etiqueta chamada "Orgânico" — ` +
        `crie-a no painel antes (o script não cria etiqueta)`
    );
  }
  console.log(`  etiqueta: "${etiqueta.name}" (id ${etiqueta.id})\n`);

  /*
   * A janela corta pelo dia CIVIL do Brasil, não pelo relógio do processo: o
   * container roda em UTC, e entre 21h e a meia-noite daqui o UTC já está no
   * dia seguinte. Mesma armadilha que a régua de cobrança e o aniversário já
   * documentam.
   */
  const candidatos = await sequelize.query<{
    ticketId: number;
    marcador: string | null;
  }>(
    `
    SELECT t.id AS "ticketId",
           -- A 1ª mensagem RECEBIDA, já normalizada. É por ela que se sabe se
           -- o lead chegou com frase de marcação esperando decisão.
           (SELECT ${expressaoDoMarcador("m.body")}
              FROM "Messages" m
             WHERE m."ticketId" = t.id
               AND m."fromMe" = false
               AND m."importedHistory" = false
               AND m.body IS NOT NULL
             ORDER BY m."createdAt"
             LIMIT 1) AS marcador
      FROM "Tickets" t
     WHERE t."companyId" = :companyId
       AND NOT t."importedHistory"
       AND NOT t."isGroup"
       AND (t."createdAt" AT TIME ZONE 'America/Sao_Paulo')::date
             > (now() AT TIME ZONE 'America/Sao_Paulo')::date - :dias::int
       AND NOT EXISTS (SELECT 1 FROM "TicketReferrals" r WHERE r."ticketId" = t.id)
       AND NOT EXISTS (SELECT 1 FROM "TicketOrigins"   o WHERE o."ticketId" = t.id)
       AND NOT EXISTS (SELECT 1 FROM "TicketTags" tt
                        WHERE tt."ticketId" = t.id AND tt."tagId" = :tagId)
     ORDER BY t.id
    `,
    {
      replacements: { companyId, dias, tagId: etiqueta.id },
      type: QueryTypes.SELECT
    }
  );

  /*
   * A MESMA guarda do caminho ao vivo: frase que ainda espera decisão em
   * `/lead-origins` não é orgânica, é indecidida. Sem isto, rodar o script
   * reintroduziria exatamente as etiquetas que a guarda passou a evitar — foram
   * 64 na empresa 9 entre 14/08 e 01/09.
   *
   * A lista vem do `SugerirMarcadoresService`, o mesmo que a tela usa. Uma
   * segunda definição aqui divergiria da do webhook, e o script desfaria em
   * silêncio o que o webhook protege.
   */
  const pendentes = await marcadoresPendentes(companyId);
  const linhas = candidatos.filter(
    l => !(l.marcador && pendentes.has(l.marcador))
  );
  const adiados = candidatos.length - linhas.length;

  console.log(`  frases pendentes de decisão: ${pendentes.size}`);
  console.log(`a etiquetar: ${linhas.length}`);
  if (adiados) {
    console.log(
      `  adiados: ${adiados} (vieram com frase de marcação ainda não decidida — ` +
        `confirme ou ignore em /lead-origins)`
    );
  }

  if (simular) {
    console.log("\n[SIMULAÇÃO] nada foi gravado.");
    return;
  }
  if (!linhas.length) return;

  /*
   * Em lotes. Quem impede a linha repetida é o `NOT EXISTS` da consulta acima,
   * e NÃO o `ON CONFLICT`: **`TicketTags` não tem chave primária nem índice
   * único** — só duas FKs —, então `ON CONFLICT DO NOTHING` ali não faz nada.
   * Descoberto duplicando uma linha de verdade em produção, não lendo o schema.
   * Ele fica como rede para o dia em que o índice existir; a garantia de hoje
   * é a consulta.
   */
  const LOTE = 200;
  let gravados = 0;

  for (let i = 0; i < linhas.length; i += LOTE) {
    const pedaco = linhas.slice(i, i + LOTE).map(l => l.ticketId);
    const [, meta] = await sequelize.query(
      `INSERT INTO "TicketTags" ("ticketId", "tagId", "createdAt", "updatedAt")
       SELECT x, :tagId, now(), now() FROM unnest(ARRAY[:ids]::int[]) AS x
       ON CONFLICT DO NOTHING`,
      { replacements: { ids: pedaco, tagId: etiqueta.id } }
    );
    gravados += Number((meta as any)?.rowCount) || pedaco.length;
    process.stdout.write(`  ${Math.min(i + LOTE, linhas.length)}/${linhas.length}\r`);
  }

  console.log(`\n================ RESUMO ================`);
  console.log(`  etiquetados: ${gravados}`);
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
