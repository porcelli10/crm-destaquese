/*
 * Leva a **Central de Cadastros** da loja para a ficha do cliente no CRM.
 *
 *   node dist/scripts/importarFichaDeCadastros.js <arquivo.json> <companyId> [opções]
 *
 *   --simular        não grava nada; percorre tudo e relata
 *   --criar-contato  cria contato para o cadastro que ainda não tem um
 *   --sem-email      não mexe no campo Email do contato
 *   --limite=N       para depois de N cadastros (para um primeiro ensaio)
 *
 * O JSON é produzido fora daqui, a partir do PDF que o sistema de cadastros
 * emite ("Listagem de Pessoas"). Mesma divisão do catálogo importado de PDF da
 * Tupã: o que é específico daquele arquivo — largura de coluna, quebra de linha,
 * onde um registro acaba — fica no script de extração, e o que o CRM decide
 * mora em `helpers/cadastroDaCentral`, com teste.
 *
 * ## A ficha mora no CONTATO, e é isso que decide o alcance
 *
 * Medido no arquivo da FortMaxx (empresa 19, 2.948 contatos): dos **199
 * cadastros**, 113 achavam contato pelo telefone. Os outros são clientes de
 * balcão que nunca escreveram para a loja — sem contato não há onde gravar, e é
 * por isso que criá-los é uma opção EXPLÍCITA e não o padrão.
 *
 * Com `--criar-contato`, o resultado final foi **180 dos 199 cadastros com
 * ficha**, em 193 contatos (71 criados). Os 19 restantes: 11 não têm telefone no
 * cadastro da loja, 4 têm telefone que não dá para usar, e **4 são o cadastro
 * gêmeo de um cliente que já ficou coberto** pela disputa resolvida.
 *
 * ## Ele grava pelo caminho do painel, de propósito
 *
 * `SalvarFichaPeloPainelService` fixa o campo, emite o socket da gaveta e
 * **empurra a ficha para o agente de IA**. Um `INSERT` direto em
 * `ContactAgentFields` gravaria no banco e deixaria o agente sem saber: ele
 * continuaria perguntando o endereço que já está na tela, e a única forma de a
 * ficha chegar até ele seria ele mesmo escrever alguma coisa antes.
 *
 * `pinnedByUserId` vai **nulo**: ninguém clicou. Carimbar um admin faria a
 * gaveta dizer que uma pessoa digitou aquilo.
 *
 * ## O que ele NÃO faz
 *
 * - **Não renomeia contato que já existe.** O nome tem uma casa só, e nome posto
 *   por atendente não é sobrescrito. Os contatos cujo nome é o próprio número
 *   (11 dos alcançados, 553 na empresa) são CONTADOS no relatório para quem
 *   opera decidir — o script não decide por ele.
 * - **Não abre atendimento.** Cadastro de balcão não está esperando resposta;
 *   abrir ticket despejaria dezenas de cards na fila FixIA. É a mesma decisão da
 *   roleta premiada e do envio da O.S.
 * - **Não sobrescreve e-mail já preenchido.** Os que divergem vão para o
 *   relatório. Na FortMaxx apenas 1 contato tinha e-mail antes, então na prática
 *   ele só preencheu o que estava vazio.
 * - **Não completa valor que o relatório cortou.** Ver o docblock do helper: 59
 *   dos 172 CEPs vêm incompletos e 9 telefones também. Telefone truncado é
 *   descartado, porque um dígito faltando acha o contato ERRADO.
 */
import "../bootstrap";
// Registra os models na instância do Sequelize. Sem este import, a primeira
// consulta morre com "Model not initialized: ... needs to be added to a
// Sequelize instance" — o model existe, mas ninguém o ligou ao banco.
import "../database";
import fs from "fs";
import http from "http";
import { initIO } from "../libs/socket";
import Contact from "../models/Contact";
import ContactAgentField from "../models/ContactAgentField";
import Setting from "../models/Setting";
import { logger } from "../utils/logger";
import FindContactByNumber from "../helpers/FindContactByNumber";
import CreateOrUpdateContactService from "../services/ContactServices/CreateOrUpdateContactService";
import SalvarFichaPeloPainelService from "../services/ContactAgentFieldServices/SalvarFichaPeloPainelService";
import ListaDeCamposService from "../services/ContactAgentFieldServices/ListaDeCamposService";
import { normalizarListaDeCampos } from "../services/ContactAgentFieldServices/fichaDoAgente";
import {
  CAMPO_CODIGO,
  CAMPO_DATA_CADASTRO,
  CAMPO_DOCUMENTO,
  CAMPO_ENDERECO,
  camposDaFicha,
  emailDoCadastro,
  nomeDoCadastro,
  ParDeCadastro,
  RegistroDaCentral,
  separarConflitos,
  telefonesParaProcurar,
  telefonesUsaveis
} from "../helpers/cadastroDaCentral";

const argumentos = process.argv.slice(2);
const arquivo = argumentos[0];
const companyId = Number(argumentos[1]);

const opcao = (nome: string, padrao = ""): string => {
  const achado = argumentos.find(a => a.startsWith(`--${nome}=`));
  return achado ? achado.split("=").slice(1).join("=") : padrao;
};

const simular = argumentos.includes("--simular");
const criarContato = argumentos.includes("--criar-contato");
const semEmail = argumentos.includes("--sem-email");
const limite = Number(opcao("limite", "0"));

if (!arquivo || !companyId) {
  console.error(
    "uso: node dist/scripts/importarFichaDeCadastros.js <arquivo.json> <companyId> " +
      "[--simular] [--criar-contato] [--sem-email] [--limite=N]"
  );
  process.exit(1);
}

const executar = async (): Promise<void> => {
  /*
   * Script de linha de comando não tem socket.io, e `getIO()` lança. Um servidor
   * HTTP que nunca escuta em porta nenhuma satisfaz o `initIO` sem abrir nada.
   *
   * **Os emits caem no vazio, e isso é esperado**: não há adapter de Redis,
   * então o socket é local ao processo e os clientes estão no servidor de
   * verdade. Banco e push ao agente ficam corretos; quem estiver com a gaveta
   * aberta vê a ficha no F5.
   */
  initIO(http.createServer());

  const registros: RegistroDaCentral[] = JSON.parse(
    fs.readFileSync(arquivo, "utf8")
  );
  const fila = limite > 0 ? registros.slice(0, limite) : registros;

  console.log(
    `${fila.length} cadastro(s) de ${registros.length} no arquivo, empresa ${companyId}` +
      `${simular ? " — SIMULAÇÃO, nada é gravado" : ""}`
  );

  /*
   * Os campos novos entram na lista da empresa ANTES de qualquer gravação. Sem
   * isso o valor é gravado e aparece no fim da ficha, fora da ordem da gaveta —
   * e o agente não recebe o nome do campo na lista dele, então nunca o preenche
   * sozinho depois.
   */
  const listaAtual = await ListaDeCamposService(companyId);
  const listaNova = normalizarListaDeCampos([
    ...listaAtual,
    CAMPO_ENDERECO,
    CAMPO_DOCUMENTO,
    CAMPO_CODIGO,
    CAMPO_DATA_CADASTRO
  ]);
  const faltavam = listaNova.filter(c => !listaAtual.includes(c));
  if (faltavam.length) {
    console.log(`campos a acrescentar na ficha da empresa: ${faltavam.join(", ")}`);
    if (!simular) {
      const [setting] = await Setting.findOrCreate({
        where: { companyId, key: "agentFieldList" },
        defaults: {
          companyId,
          key: "agentFieldList",
          value: JSON.stringify(listaNova)
        } as any
      });
      await setting.update({ value: JSON.stringify(listaNova) });
    }
  }

  // 1ª passada: descobrir o contato de cada cadastro, sem gravar nada.
  const pares: ParDeCadastro[] = [];
  const porCod = new Map<string, RegistroDaCentral>();
  const semTelefone: string[] = [];
  const semContato: string[] = [];

  for (const r of fila) {
    porCod.set(r.cod, r);
    /*
     * Procurar aceita mais do que criar: o número de 10 dígitos escrito no
     * espaçamento de celular entra aqui, porque achar um contato com ele é a
     * prova de que existe. Ver `telefonesParaProcurar`.
     */
    const numeros = telefonesParaProcurar(r);
    if (!numeros.length) {
      semTelefone.push(r.cod);
      continue;
    }

    const achados: number[] = [];
    for (const numero of numeros) {
      const contato = await FindContactByNumber(numero, companyId);
      if (contato && !achados.includes(contato.id)) achados.push(contato.id);
    }

    if (!achados.length) {
      semContato.push(r.cod);
      continue;
    }
    for (const contactId of achados) pares.push({ cod: r.cod, contactId });
  }

  console.log(
    `\nsem telefone usável: ${semTelefone.length} | sem contato no CRM: ${semContato.length}`
  );

  // 2ª passada: criar os contatos que faltam, se pedido.
  const criados: ParDeCadastro[] = [];
  if (criarContato && semContato.length) {
    console.log(`\ncriando contato para ${semContato.length} cadastro(s)...`);
    for (const cod of semContato) {
      const r = porCod.get(cod)!;
      /*
       * Criar exige número COMPLETO. Quem só tem telefone ambíguo (10 dígitos no
       * espaçamento de celular) chegou aqui porque a busca não achou contato —
       * e criar com ele seria inventar uma pessoa a partir de um número que pode
       * estar com um dígito faltando.
       */
      const [numero] = telefonesUsaveis(r);
      if (!numero) {
        console.log(`  cod ${cod}: só tem telefone ambíguo, não crio contato`);
        continue;
      }
      const nome = nomeDoCadastro(r) || numero;
      if (simular) {
        criados.push({ cod, contactId: 0 });
        continue;
      }
      try {
        const contato = await CreateOrUpdateContactService({
          name: nome,
          number: numero,
          isGroup: false,
          email: semEmail ? "" : emailDoCadastro(r),
          companyId
        });
        criados.push({ cod, contactId: contato.id });
      } catch (err: any) {
        console.log(`  cod ${cod}: falhou ao criar (${err?.message || err})`);
      }
    }
    console.log(`  criados: ${criados.length}`);
  }

  /*
   * O conflito é decidido DEPOIS de criar, e a ordem custou uma execução.
   *
   * Decidido antes, dois cadastros que compartilham telefone e ainda não tinham
   * contato passavam os dois: o primeiro CRIAVA o contato, o segundo o ENCONTRAVA
   * (o `CreateOrUpdateContactService` procura pelas variantes do 9º dígito), e as
   * duas fichas eram gravadas no mesmo contato com a última vencendo em silêncio
   * — exatamente o que a regra existe para impedir. Aconteceu na primeira
   * execução real, com dois pares (o mesmo cliente cadastrado duas vezes na
   * loja, um como CNPJ e outro como CPF).
   */
  /*
   * O que JÁ está gravado vence o desempate de uma disputa. Sem ler isto, uma
   * segunda execução trocaria a ficha de lugar só para deixar outro código nela.
   */
  const jaGravados = new Set(
    (
      await ContactAgentField.findAll({
        where: { companyId, name: CAMPO_CODIGO },
        attributes: ["contactId", "value"]
      })
    ).map(f => `${f.value}:${f.contactId}`)
  );

  const { aplicar, conflitos, resolvidos } = separarConflitos(
    [...pares, ...criados.filter(c => c.contactId)],
    { registros: porCod, jaGravados }
  );

  const descrever = (cods: string[]) =>
    cods
      .map(cod => `${cod} (${porCod.get(cod)?.documento || "sem documento"})`)
      .join(", ");

  if (resolvidos.length) {
    console.log(
      `\nDISPUTA RESOLVIDA — o mesmo cliente cadastrado mais de uma vez na loja:`
    );
    for (const r of resolvidos) {
      const contato = await Contact.findByPk(r.contactId);
      console.log(
        `  contato ${r.contactId} (${contato?.name ?? "?"}) <- ${descrever(r.cods)}` +
          ` => gravado o cod ${r.escolhido}`
      );
    }
  }

  if (conflitos.length) {
    console.log(
      `\nCONFLITO — contatos DIFERENTES disputando o mesmo número, nenhum gravado:`
    );
    for (const c of conflitos) {
      const contato = await Contact.findByPk(c.contactId);
      console.log(
        `  contato ${c.contactId} (${contato?.name ?? "?"}) <- cods ${descrever(c.cods)}`
      );
    }
  }

  // 3ª passada: a ficha.
  const idsCriados = new Set(criados.map(c => c.contactId).filter(Boolean));
  const destinos = aplicar;
  /*
   * Na simulação o contato novo ainda não tem id, então ele não entra em
   * `destinos` e a ficha dele não é percorrida. Contá-lo aqui é o que impede o
   * ensaio de anunciar 115 quando a execução real vai gravar 187.
   *
   * O número do ensaio é o TETO: sem id não há como saber se dois cadastros vão
   * cair no mesmo contato novo, e a execução real barra esses por conflito.
   */
  let fichasEmNovos = simular ? criados.length : 0;
  let fichas = 0;
  let emails = 0;
  const emailDivergente: string[] = [];
  const semPushAoAgente: string[] = [];
  let falhas = 0;

  for (const { cod, contactId } of destinos) {
    const r = porCod.get(cod)!;
    const campos = camposDaFicha(r);
    if (!campos.length) continue;

    try {
      /*
       * O e-mail é decidido ANTES do desvio da simulação, senão o ensaio
       * relataria "0 e-mails" — e quem confia nesse número acha que não há nada
       * a preencher. A régua do relatório é a de sempre: distinguir "não havia o
       * que fazer" de "não fiz".
       */
      const email = semEmail ? "" : emailDoCadastro(r);
      let contato: Contact | null = null;
      let preencherEmail = false;
      if (email) {
        contato = await Contact.findOne({ where: { id: contactId, companyId } });
        const atual = String(contato?.email || "").trim();
        if (!atual) {
          preencherEmail = true;
        } else if (atual.toLowerCase() !== email.toLowerCase()) {
          emailDivergente.push(`${cod}: CRM "${atual}" x cadastro "${email}"`);
        }
      }

      if (simular) {
        fichas += 1;
        if (preencherEmail) emails += 1;
        continue;
      }

      const { envio } = await SalvarFichaPeloPainelService({
        contactId,
        companyId,
        userId: null,
        campos
      });
      if (idsCriados.has(contactId)) fichasEmNovos += 1;
      else fichas += 1;
      if (!envio.enviado) semPushAoAgente.push(cod);

      if (preencherEmail && contato) {
        await contato.update({ email });
        emails += 1;
      }
    } catch (err: any) {
      falhas += 1;
      console.log(`  cod ${cod} / contato ${contactId}: ${err?.message || err}`);
    }
  }

  // Quem está com o número no lugar do nome — o script NÃO renomeia, só conta.
  const ids = [...new Set(destinos.map(d => d.contactId))];
  const numeroComoNome = ids.length
    ? (
        await Contact.findAll({
          where: { id: ids, companyId },
          attributes: ["id", "name"]
        })
      ).filter(c => /^\d+$/.test(c.name)).length
    : 0;

  console.log(`\n--- resumo ---`);
  console.log(`fichas em contato existente: ${fichas}`);
  console.log(`fichas em contato criado   : ${fichasEmNovos}`);
  console.log(`e-mails preenchidos      : ${emails}`);
  console.log(`contatos criados         : ${criados.filter(c => c.contactId || simular).length}`);
  console.log(`cadastros sem telefone   : ${semTelefone.length}${semTelefone.length ? ` (${semTelefone.join(" ")})` : ""}`);
  console.log(`cadastros sem contato    : ${semContato.length}`);
  console.log(`disputas resolvidas      : ${resolvidos.length}`);
  console.log(`conflitos (não gravados) : ${conflitos.length}`);
  console.log(`falhas                   : ${falhas}`);
  console.log(`contatos com o número no lugar do nome: ${numeroComoNome}`);
  if (emailDivergente.length) {
    console.log(`\ne-mail diferente do que já está no CRM (NÃO sobrescrito):`);
    emailDivergente.forEach(l => console.log(`  ${l}`));
  }
  if (semPushAoAgente.length) {
    console.log(
      `\nficha gravada mas NÃO empurrada ao agente (${semPushAoAgente.length}): ` +
        `${semPushAoAgente.join(" ")}`
    );
    console.log(
      "  o agente pega essas na primeira vez que ele mesmo gravar algo — a" +
        " resposta do CRM devolve a ficha inteira"
    );
  }
};

executar()
  .then(() => {
    // Sem o exit o pool do Sequelize segura o processo, e o Node não descarrega
    // o buffer do stdout quando a saída é um pipe: o script parece travado sem
    // imprimir nada, com o trabalho já feito.
    process.exit(0);
  })
  .catch(err => {
    logger.error(err);
    process.exit(1);
  });
