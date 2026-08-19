/*
 * Tira o selo de ROBÔ das mensagens que foram escritas por uma PESSOA.
 *
 *   node dist/scripts/corrigirAutoriaDeMensagensImportadas.js <companyId> [--simular]
 *
 * ## O defeito
 *
 * O export do agente de IA (a tabela do Supabase) marca `role: "assistant"` em
 * tudo que SAI da conta — inclusive no que o atendente digitou pelo CRM de
 * origem, que vai com a assinatura dele no corpo (`*Jamili Santos*:`).
 * `lerCsvDoAgente` traduz `assistant` para `origin: "ai"` sem olhar o corpo, e
 * o `MessageAuthorBadge` desenha o robô.
 *
 * Medido na IBTECH (empresa 9) em 2026-08-19: **981 mensagens** com selo de
 * robô e assinatura de pessoa. Na conversa, isso credita ao agente de IA o
 * trabalho de quatro atendentes — e é a mesma leitura errada que faria alguém
 * concluir que "a IA respondeu tudo isso".
 *
 * ## O que muda, e o que não
 *
 * - `origin: "ai"` → **`"user"`**, que o selo lê como "respondida por uma
 *   pessoa, pelo CRM".
 * - `userId` é preenchido **quando o nome da assinatura é usuário desta
 *   empresa** — aí o tooltip passa a dizer o nome. Nome que não é usuário
 *   daqui fica sem `userId`: o selo continua correto ("uma pessoa"), e
 *   inventar um vínculo apontaria para a pessoa errada.
 * - **O corpo NÃO é tocado.** A assinatura continua legível na conversa; ela é
 *   a única prova de autoria que este histórico tem, e apagá-la destruiria a
 *   evidência que este próprio script usa.
 * - **`origin: "ai"` sem assinatura não é tocado.** É o agente de verdade — a
 *   assinatura é justamente o que separa os dois.
 *
 * ## Por que a regra vem do helper, e não de um regex em SQL
 *
 * `nomeNaAssinatura` é a mesma função que o `reclassificarAtendimentosPorAutoria`
 * usa para decidir a aba do atendimento. Com duas réguas, uma mensagem viraria
 * `user` aqui e continuaria contando como IA lá — e o ticket ficaria numa aba
 * que contradiz o selo dentro dele. O SQL faz só a peneira grossa
 * (`origin = 'ai'` e corpo começando com `*`); quem decide é o helper.
 *
 * Rodar de novo é seguro: a segunda passada não encontra nada, porque o que
 * foi corrigido deixou de ser `origin = 'ai'`.
 */
import "../bootstrap";
import { Op } from "sequelize";
import sequelize from "../database";
import Message from "../models/Message";
import User from "../models/User";
import { nomeNaAssinatura } from "../helpers/backupDeConversas";
import { semAcento } from "../helpers/buscaSemAcento";

const argumentos = process.argv.slice(2);
const companyId = Number(argumentos[0]);
const simular = argumentos.includes("--simular");

if (!companyId) {
  console.error(
    "uso: node dist/scripts/corrigirAutoriaDeMensagensImportadas.js <companyId> [--simular]"
  );
  process.exit(1);
}

const chaveDoNome = (nome: string): string =>
  semAcento(String(nome || "").trim()).replace(/\s+/g, " ");

const executar = async (): Promise<void> => {
  console.log(`\n=== corrigir autoria — empresa ${companyId} ===`);
  if (simular) console.log("    [SIMULAÇÃO] nada será gravado\n");

  const usuarios = await User.findAll({
    where: { companyId },
    attributes: ["id", "name"]
  });
  const porNome = new Map<string, number>();
  usuarios.forEach(u => porNome.set(chaveDoNome(u.name), u.id));

  // Peneira grossa no banco; quem decide o que é assinatura é o helper.
  const candidatas = await Message.findAll({
    where: { companyId, origin: "ai", body: { [Op.like]: "*%" } },
    attributes: ["id", "body", "userId"]
  });
  console.log(`candidatas (origin=ai, corpo começando com "*"): ${candidatas.length}`);

  const porAtendente = new Map<string, { userId: number | null; ids: string[] }>();
  let semAssinatura = 0;

  candidatas.forEach(m => {
    const nome = nomeNaAssinatura(m.body || "");
    if (!nome) {
      semAssinatura += 1;
      return;
    }
    const userId = porNome.get(chaveDoNome(nome)) ?? null;
    const atual = porAtendente.get(nome) || { userId, ids: [] };
    atual.ids.push(m.id);
    porAtendente.set(nome, atual);
  });

  const total = [...porAtendente.values()].reduce((s, v) => s + v.ids.length, 0);

  console.log(`descartadas por não serem assinatura (negrito comum): ${semAssinatura}`);
  console.log(`a corrigir: ${total}\n`);

  [...porAtendente.entries()]
    .sort((a, b) => b[1].ids.length - a[1].ids.length)
    .forEach(([nome, v]) =>
      console.log(
        `  ${nome}: ${v.ids.length} ${
          v.userId ? `-> userId ${v.userId}` : "(não é usuário desta empresa; fica sem vínculo)"
        }`
      )
    );

  if (simular) {
    console.log("\n[SIMULAÇÃO] nada foi gravado.");
    return;
  }

  let corrigidas = 0;
  for (const [, v] of porAtendente) {
    // Um UPDATE por atendente, não um por mensagem: são centenas de linhas e
    // o `userId` é o mesmo dentro de cada grupo.
    const [quantas] = await Message.update(
      { origin: "user", ...(v.userId ? { userId: v.userId } : {}) },
      { where: { id: { [Op.in]: v.ids }, companyId } }
    );
    corrigidas += quantas;
  }

  console.log(`\n================ RESUMO ================`);
  console.log(`  mensagens corrigidas: ${corrigidas}`);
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
