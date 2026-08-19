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

/** O primeiro nome, para casar "Nathalye" com a usuária "Nathalye Alves". */
const primeiroNome = (nome: string): string => chaveDoNome(nome).split(" ")[0];

/**
 * De um nome de assinatura para o id do usuário, quando dá para ter certeza.
 *
 * Casa pelo nome inteiro e, não achando, pelo PRIMEIRO NOME — mas só quando
 * aquele primeiro nome é único entre os usuários da empresa. A mesma atendente
 * assina de três jeitos no histórico da IBTECH ("Nathalye Alves", "Nathalye" e
 * "NATHALYE", 15.072 mensagens somadas), e exigir o nome inteiro deixaria um
 * terço delas sem nome nenhum.
 *
 * **Primeiro nome repetido não casa.** Havendo duas Marias na equipe, uma
 * assinatura "Maria" não diz qual das duas — e creditar a resposta à pessoa
 * errada é pior do que não creditar a ninguém.
 */
const montarIndiceDeNomes = (
  usuarios: Array<{ id: number; name: string }>
): ((nome: string) => number | null) => {
  const inteiros = new Map<string, number>();
  const contagemDePrimeiros = new Map<string, number>();
  const primeiros = new Map<string, number>();

  usuarios.forEach(u => {
    inteiros.set(chaveDoNome(u.name), u.id);
    const p = primeiroNome(u.name);
    contagemDePrimeiros.set(p, (contagemDePrimeiros.get(p) || 0) + 1);
    primeiros.set(p, u.id);
  });

  return (nome: string): number | null => {
    const chave = chaveDoNome(nome);
    if (inteiros.has(chave)) return inteiros.get(chave)!;
    const p = primeiroNome(nome);
    if (contagemDePrimeiros.get(p) === 1) return primeiros.get(p)!;
    return null;
  };
};

const executar = async (): Promise<void> => {
  console.log(`\n=== corrigir autoria — empresa ${companyId} ===`);
  if (simular) console.log("    [SIMULAÇÃO] nada será gravado\n");

  const usuarios = await User.findAll({
    where: { companyId },
    attributes: ["id", "name"]
  });
  const acharUsuario = montarIndiceDeNomes(
    usuarios.map(u => ({ id: u.id, name: u.name }))
  );

  /*
   * Duas correções, na mesma peneira:
   *
   * 1. `origin: "ai"` com assinatura de pessoa — o selo de robô no lugar
   *    errado, que é o defeito principal.
   * 2. `origin: "user"` SEM `userId` — o selo já diz "uma pessoa", mas não diz
   *    quem. São as importações do CRM antigo, feitas quando nenhum daqueles
   *    nomes era usuário deste CRM; hoje três deles são, e o nome estava ali
   *    no corpo o tempo todo.
   */
  const candidatas = await Message.findAll({
    where: {
      companyId,
      body: { [Op.like]: "*%" },
      [Op.or]: [{ origin: "ai" }, { origin: "user", userId: null as any }]
    },
    attributes: ["id", "body", "userId", "origin"]
  });
  console.log(`candidatas (corpo começando com "*"): ${candidatas.length}`);

  const porAtendente = new Map<
    string,
    { userId: number | null; ids: string[]; eraIA: number }
  >();
  let semAssinatura = 0;
  let semProveito = 0;

  candidatas.forEach(m => {
    const nome = nomeNaAssinatura(m.body || "");
    if (!nome) {
      semAssinatura += 1;
      return;
    }
    const userId = acharUsuario(nome);

    // `origin` já correto e nome que não é usuário daqui: não há o que gravar.
    // Sem esta guarda, um UPDATE inútil tocaria dezenas de milhares de linhas.
    if (m.origin === "user" && !userId) {
      semProveito += 1;
      return;
    }

    const atual = porAtendente.get(nome) || { userId, ids: [], eraIA: 0 };
    atual.ids.push(m.id);
    if (m.origin === "ai") atual.eraIA += 1;
    porAtendente.set(nome, atual);
  });

  const total = [...porAtendente.values()].reduce((s, v) => s + v.ids.length, 0);

  console.log(`descartadas por não serem assinatura (negrito comum): ${semAssinatura}`);
  console.log(`já corretas e sem usuário para vincular: ${semProveito}`);
  console.log(`a corrigir: ${total}\n`);

  [...porAtendente.entries()]
    .sort((a, b) => b[1].ids.length - a[1].ids.length)
    .forEach(([nome, v]) =>
      console.log(
        `  ${nome}: ${v.ids.length}` +
          (v.eraIA ? ` (${v.eraIA} com selo de robô)` : "") +
          (v.userId
            ? ` -> userId ${v.userId}`
            : " (não é usuário desta empresa; fica sem vínculo)")
      )
    );

  if (simular) {
    console.log("\n[SIMULAÇÃO] nada foi gravado.");
    return;
  }

  let corrigidas = 0;
  const TAMANHO_DO_LOTE = 1000;

  for (const [, v] of porAtendente) {
    // Um UPDATE por grupo de atendente (o `userId` é o mesmo dentro de cada
    // um), fatiado: são dezenas de milhares de linhas e um `IN` com tudo de
    // uma vez estoura o limite de parâmetros da consulta.
    for (let i = 0; i < v.ids.length; i += TAMANHO_DO_LOTE) {
      const lote = v.ids.slice(i, i + TAMANHO_DO_LOTE);
      const [quantas] = await Message.update(
        { origin: "user", ...(v.userId ? { userId: v.userId } : {}) },
        { where: { id: { [Op.in]: lote }, companyId } }
      );
      corrigidas += quantas;
      process.stdout.write(`  ${corrigidas}/${total}\r`);
    }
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
