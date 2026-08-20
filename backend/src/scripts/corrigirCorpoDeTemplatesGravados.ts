/*
 * Troca o rótulo `[Template enviado: <nome>]` pelo TEXTO que o cliente leu.
 *
 *   node dist/scripts/corrigirCorpoDeTemplatesGravados.js [companyId] [--simular]
 *
 *   sem companyId  → todas as empresas
 *   --simular      → não grava nada; mostra o que trocaria
 *
 * ## O que aconteceu
 *
 * Os senders de template gravam no histórico o `previewBody` que quem chamou
 * mandou junto; sem ele, gravavam o rótulo. As **automações do Kanban** nunca
 * mandaram: o `KanbanAutomationsModal` guarda só `{ templateName,
 * languageCode }`, e não existe campo de corpo ali. Medido em 2026-08-20: 48
 * mensagens em 5 empresas, todas de automação — 25 delas na Jacell (empresa 7).
 *
 * O rótulo também virou `Tickets.lastMessage`, então a lista de atendimentos
 * mostrava a mesma coisa. Os dois são corrigidos aqui.
 *
 * Daqui para frente quem resolve é `BuscarCorpoDoTemplateService`, chamado
 * pelos dois senders. Este script é o acerto do que já está gravado.
 *
 * ## De onde vem o corpo
 *
 * Da própria Meta (ou do Hub), pela conexão do ticket — a mesma fonte que o
 * cliente leu. Não há cópia no CRM para consultar.
 *
 * **Ticket órfão** (`whatsappId` nulo, o que acontece quando a conexão é
 * recriada — a FK é `SET NULL`) cai na conexão oficial ATUAL da mesma empresa.
 * É a mesma loja, e o corpo de `pronto_retirada` carrega o endereço dela;
 * atravessar empresa é que gravaria o endereço de outro. Sem nenhuma conexão
 * utilizável, a mensagem é contada como **não resolvida** e fica como está —
 * inventar o texto seria pior que o rótulo.
 */

import "../bootstrap";
import { QueryTypes } from "sequelize";
import sequelize from "../database";
import Whatsapp from "../models/Whatsapp";
import Message from "../models/Message";
import Ticket from "../models/Ticket";
import { corpoDoTemplateEnviado } from "../helpers/corpoDoTemplate";
import { listOfficialTemplates } from "../services/WABAServices/whatsappOfficialApi";
import { listIaSolutionTemplates } from "../services/IaSolutionServices/iaSolutionApi";

const args = process.argv.slice(2);
const simular = args.includes("--simular");
const empresaAlvo = Number(args.find(a => /^\d+$/.test(a)) || 0);

interface Linha {
  id: string;
  ticketId: number;
  companyId: number;
  body: string;
  whatsappId: number | null;
}

/*
 * O nome sai do corpo AQUI, e não de um `substring(... from ...)` no SQL.
 *
 * A primeira versão extraía no Postgres e a consulta devolveu `"T"` para as 48
 * linhas: dentro de um template literal, `\[` é escape desconhecido e o
 * JavaScript **descarta a barra** — o banco recebeu `[Template enviado: (.*)]`,
 * que é uma CLASSE DE CARACTERES e casa uma letra só. Não deu erro em lugar
 * nenhum, e no `psql` a mesma consulta funciona: o defeito está no caminho até
 * ele. É a armadilha já anotada em `__tests__/SqlDosMarcadores.spec.ts`, e a
 * defesa que de fato vale é não escrever regex em SQL cru quando dá para ler o
 * campo e resolver em JavaScript.
 */
const RÓTULO = /^\[Template enviado: (.*)\]$/;

const nomeDoTemplate = (body: string): string =>
  (RÓTULO.exec(String(body ?? "").trim())?.[1] || "").trim();

/** Uma busca por conexão, não uma por mensagem. */
const listas = new Map<number, any[]>();

const listaDaConexao = async (whatsapp: Whatsapp): Promise<any[]> => {
  const guardada = listas.get(whatsapp.id);
  if (guardada) return guardada;

  const lista =
    whatsapp.channel === "iasolution"
      ? await listIaSolutionTemplates(whatsapp)
      : await listOfficialTemplates(whatsapp);

  listas.set(whatsapp.id, lista);
  return lista;
};

/** Conexão do ticket; sendo órfão, a oficial atual da mesma empresa. */
const conexoesPorEmpresa = new Map<number, Whatsapp | null>();

const resolverConexao = async (linha: Linha): Promise<Whatsapp | null> => {
  if (linha.whatsappId) return Whatsapp.findByPk(linha.whatsappId);

  if (!conexoesPorEmpresa.has(linha.companyId)) {
    const substituta = await Whatsapp.findOne({
      where: { companyId: linha.companyId, channel: "official" },
      order: [["id", "DESC"]]
    });
    conexoesPorEmpresa.set(linha.companyId, substituta);
  }

  return conexoesPorEmpresa.get(linha.companyId) || null;
};

const executar = async (): Promise<void> => {
  const linhas: Linha[] = await sequelize.query(
    `SELECT m.id,
            m."ticketId",
            m."companyId",
            m.body,
            t."whatsappId"
       FROM "Messages" m
       JOIN "Tickets" t ON t.id = m."ticketId"
      WHERE m.body LIKE '[Template enviado%'
        ${empresaAlvo ? 'AND m."companyId" = :empresa' : ""}
      ORDER BY m."createdAt"`,
    {
      type: QueryTypes.SELECT,
      replacements: empresaAlvo ? { empresa: empresaAlvo } : {}
    }
  );

  console.log(
    `${linhas.length} mensagem(ns) com rótulo${
      empresaAlvo ? ` na empresa ${empresaAlvo}` : ""
    }${simular ? "  [SIMULAÇÃO]" : ""}\n`
  );

  let corrigidas = 0;
  let semCorpo = 0;
  let semConexao = 0;
  let ultimas = 0;

  for (const linha of linhas) {
    const templateName = nomeDoTemplate(linha.body);
    const whatsapp = await resolverConexao(linha);

    if (!whatsapp) {
      semConexao += 1;
      console.log(`  - msg ${linha.id}: sem conexão utilizável, mantida`);
      continue;
    }

    let corpo: string | undefined;
    try {
      corpo = corpoDoTemplateEnviado(
        await listaDaConexao(whatsapp),
        templateName,
        undefined
      );
    } catch (err: any) {
      console.log(
        `  ! conexão ${whatsapp.id}: ${err?.response?.data?.error?.message ||
          err?.message}`
      );
    }

    if (!corpo) {
      semCorpo += 1;
      console.log(
        `  - msg ${linha.id}: "${templateName}" não está mais aprovado na conexão ${whatsapp.id}, mantida`
      );
      continue;
    }

    corrigidas += 1;
    console.log(
      `  ✓ ticket ${linha.ticketId}  ${templateName} → ${corpo
        .replace(/\s+/g, " ")
        .slice(0, 70)}…`
    );

    if (simular) {
      // Contar, e não somar zero: um resumo que diz "0" onde vai mexer em 40
      // esconde metade do efeito de quem está decidindo se roda.
      ultimas += await Ticket.count({
        where: { id: linha.ticketId, lastMessage: linha.body }
      });
      continue;
    }

    await Message.update({ body: corpo }, { where: { id: linha.id } });

    // O `lastMessage` só é reescrito quando ainda é AQUELE rótulo: se o
    // cliente respondeu depois, a última mensagem é outra e sobrescrever
    // faria a lista de atendimentos mentir.
    const [mexidos] = await Ticket.update(
      { lastMessage: corpo },
      { where: { id: linha.ticketId, lastMessage: linha.body } }
    );
    ultimas += mexidos;
  }

  console.log(`\n================ RESUMO ================`);
  console.log(`  corrigidas:                 ${corrigidas}`);
  console.log(`  lastMessage atualizado:     ${ultimas}`);
  console.log(`  template não mais aprovado: ${semCorpo}`);
  console.log(`  sem conexão:                ${semConexao}`);
  if (simular) console.log(`  (simulação — nada foi gravado)`);
};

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
