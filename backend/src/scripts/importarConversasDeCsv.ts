/*
 * Importa o histórico de conversas exportado de OUTRO CRM, a partir de um CSV.
 *
 *   node dist/scripts/importarConversasDeCsv.js <arquivo.csv> <companyId> <whatsappId> [opções]
 *
 *   --corte=<ISO>   descarta mensagem com `createdAt` >= este instante
 *   --desde=<ISO>   ignora mensagem ANTERIOR a este instante
 *   --conferir-desde=<ISO>
 *                   a partir deste instante, confere por CONTEÚDO antes de
 *                   inserir, em vez de confiar no id (ver abaixo)
 *   --simular       não grava nada; conta tudo e relata
 *   --sem-midia     não baixa arquivo nenhum; toda mídia vira placeholder
 *   --formato=agente
 *                   le o export do agente de IA (Supabase) em vez do CSV do CRM
 *   --lote=N        tamanho do lote de INSERT (padrão 1000)
 *   --paralelo=N    downloads simultâneos (padrão 6)
 *
 * As regras de leitura e tradução do arquivo estão em
 * `helpers/backupDeConversas` — aqui fica só o que fala com o banco e com a
 * rede. Aquilo tem teste; isto é o laço.
 *
 * ## Por que um script, e por que ele não passa pelos serviços de sempre
 *
 * Vale a mesma regra do `GravarMensagemDoHistorico`, e pelos mesmos motivos
 * medidos:
 *
 * - **Nada de `CreateMessageService`.** Ele emite um evento de socket POR
 *   MENSAGEM. São centenas de milhares — o painel de todos os atendentes
 *   receberia a enxurrada e o navegador cairia antes do fim.
 * - **Nada de `FindOrCreateTicketService`.** Ele reabre em `pending` todo
 *   ticket fechado que recebe mensagem, o que despejaria meses de conversa
 *   encerrada na aba Aguardando.
 * - **`createdAt` é o do backup.** O `ListMessagesService` ordena por ele;
 *   gravando com a data de hoje, meio ano de conversa apareceria como se
 *   tivesse acontecido agora.
 *
 * ## Duplicata: são DUAS defesas, e as duas são necessárias
 *
 * 1. **A chave primária.** Vale mais do que parece: 400.159 das 429.100 linhas
 *    do backup do Igor - IBTECH usam `wamid.*`, o MESMO id da produção, porque
 *    o cliente migrou para a Cloud API no meio do período. O
 *    `ON CONFLICT DO NOTHING` sozinho já barra a maior parte.
 * 2. **A conferência por conteúdo** (`--conferir-desde`), para o resto: as
 *    25.362 linhas da época do Baileys têm id próprio, e a mesma conversa
 *    gravada nos dois sistemas entraria duas vezes.
 *
 * Medido na janela em que os dois rodaram juntos: a chave primária barrou 183
 * e a conferência por conteúdo barrou 2.314. Nenhuma das duas sozinha teria
 * evitado duplicata na tela.
 *
 * `--corte` existe para descartar um período de propósito, NÃO como defesa
 * contra duplicata: ele joga fora às cegas. Aqui custou 4.120 mensagens reais
 * antes de alguém conferir os dois lados da janela.
 *
 * ## `--conferir-desde`: quando descartar a janela inteira é caro demais
 *
 * `--corte` assume que os dois sistemas gravaram A MESMA COISA no período em
 * que rodaram juntos. **Nem sempre gravaram.** Medido no Igor - IBTECH: na
 * janela de 12 a 15/08 o CRM antigo tinha 6.434 mensagens e este aqui só
 * 2.497 — o corte jogou fora 4.120 conversas reais que não existiam em lugar
 * nenhum.
 *
 * `--conferir-desde` troca o descarte cego por comparação: a partir daquele
 * instante, cada mensagem do arquivo é procurada entre as que já estão no
 * banco pelo **contato, direção, tipo e texto**, com 3 minutos de tolerância
 * (`TOLERANCIA_DE_TEMPO_MS`). Achou, pula; não achou, entra.
 *
 * Cada mensagem do banco casa com **no máximo uma** do arquivo. Sem isso, dez
 * "ok" seguidos do mesmo contato casariam todos com o mesmo "ok" já gravado, e
 * nove conversas entrariam duplicadas.
 *
 * ## Rodar de novo é seguro
 *
 * Mensagem é gravada com `ON CONFLICT DO NOTHING`, contato e ticket são
 * procurados antes de criar, e mídia já baixada não é baixada de novo. A
 * segunda rodada de uma importação correta grava zero mensagens.
 */
import "../bootstrap";
import fs from "fs";
import path from "path";
import https from "https";
import http from "http";
import { Op } from "sequelize";
import sequelize from "../database";
import Contact from "../models/Contact";
import Ticket from "../models/Ticket";
import Message from "../models/Message";
import Whatsapp from "../models/Whatsapp";
import { MIDIA_NAO_SINCRONIZADA } from "../services/WABAServices/GravarMensagemDoHistorico";
import {
  lerCsv,
  lerCsvDoAgente,
  classificarNumero,
  agruparPorIdentidade,
  grafiasPossiveis,
  ackDoBackup,
  tipoDeMidia,
  ehArquivoDeErro,
  nomeDoArquivo,
  idSintetico,
  temAssinaturaDeAtendente,
  corpoParaComparar,
  ehMensagemDeTexto,
  TOLERANCIA_DE_TEMPO_MS
} from "../helpers/backupDeConversas";
import { brazilianNumberVariants } from "../helpers/numeroBrasileiro";

const argumentos = process.argv.slice(2);
const arquivo = argumentos[0];
const companyId = Number(argumentos[1]);
const whatsappId = Number(argumentos[2]);

const opcao = (nome: string, padrao = ""): string => {
  const achado = argumentos.find(a => a.startsWith(`--${nome}=`));
  return achado ? achado.split("=").slice(1).join("=") : padrao;
};

const formato = opcao("formato", "crm");
const corte = opcao("corte");
const desde = opcao("desde");
const conferirDesde = opcao("conferir-desde");
const simular = argumentos.includes("--simular");
const semMidia = argumentos.includes("--sem-midia");
const tamanhoDoLote = Number(opcao("lote", "1000")) || 1000;
const paralelo = Number(opcao("paralelo", "6")) || 6;

const pastaPublica = path.resolve(__dirname, "..", "..", "public");

// Um leitor so, escolhido pelo formato do arquivo. O resto do script nao sabe
// de qual origem os dados vieram -- e nao deve saber.
const lerArquivo = formato === "agente" ? lerCsvDoAgente : lerCsv;

/**
 * Se a conferência por conteúdo pode exigir que os dois lados sejam do mesmo
 * tipo (texto ou mídia).
 *
 * **No formato do agente, não pode.** Aquele log é só texto: ele registra
 * "Url: https://instagram.com/..." onde a produção tem uma imagem com legenda.
 * Exigindo o mesmo tipo, essas mensagens não casam e entram duplicadas —
 * aconteceu, 31 vezes, e foi preciso apagar à mão. Comparar sem o tipo é
 * seguro aqui: continuam valendo contato, direção, texto idêntico e 3 minutos.
 */
const compararTipo = formato !== "agente";

/* ------------------------------------------------------------------ *
 * Download da mídia
 * ------------------------------------------------------------------ */

/**
 * `ok` baixou · `morto` o arquivo não existe mais na origem · `falhou` foi a
 * rede, e vale tentar de novo.
 */
type ResultadoDoDownload = "ok" | "morto" | "falhou";

/**
 * Quanto tempo sem receber UM BYTE antes de desistir da tentativa.
 *
 * O relógio é nosso, e é rearmado a cada pedaço que chega — não é o `timeout`
 * do socket do Node. **Confiar naquele custou uma importação:** depois de ~18
 * mil arquivos o Oracle Object Storage passou a aceitar a conexão e não
 * responder nada, o evento `timeout` do request nunca disparou, e as 8 vias
 * ficaram penduradas para sempre. O processo seguia vivo, sem baixar nada e sem
 * dar erro — o pior formato de travamento que existe.
 *
 * Inatividade, e não prazo total: um vídeo de 30 MB numa hora ruim é lento sem
 * estar travado, e um teto absoluto mataria justamente os arquivos maiores.
 */
const SEM_RESPOSTA_MS = 30000;
const TENTATIVAS = 3;

const esperar = (ms: number): Promise<void> =>
  new Promise(resolve => setTimeout(resolve, ms));

const baixarUmaVez = (
  url: string,
  destino: string
): Promise<ResultadoDoDownload> =>
  new Promise(resolve => {
    const cliente = url.indexOf("http://") === 0 ? http : https;
    const temporario = `${destino}.parcial`;
    let relogio: NodeJS.Timeout | null = null;
    let acabou = false;

    const limpar = (): void => {
      try {
        fs.unlinkSync(temporario);
      } catch (erro) {
        /* já não existe */
      }
    };

    const pedido = cliente.get(url, resposta => {
      const status = resposta.statusCode || 0;
      if (status !== 200) {
        resposta.resume();
        // 4xx é a origem dizendo que o arquivo não está mais lá — menos 408 e
        // 429, que são "tente de novo". Insistir no resto só gasta a janela,
        // mesma régua de `helpers/retentativaDeRede`.
        const apagado = status >= 400 && status < 500 && status !== 408 && status !== 429;
        terminar(apagado ? "morto" : "falhou");
        return;
      }

      const saida = fs.createWriteStream(temporario);
      resposta.on("data", rearmar);
      resposta.on("error", () => terminar("falhou"));
      resposta.pipe(saida);
      saida.on("error", () => terminar("falhou"));
      saida.on("finish", () => {
        saida.close(() => {
          // Conferido pelo ARQUIVO, não pelo código de saída: uma resposta 200
          // com corpo vazio deixaria um anexo de 0 byte na conversa. Mesma
          // regra da conversão de nota de voz.
          let tamanho = 0;
          try {
            tamanho = fs.statSync(temporario).size;
          } catch (erro) {
            tamanho = 0;
          }
          if (tamanho === 0) {
            terminar("falhou");
            return;
          }
          try {
            fs.renameSync(temporario, destino);
            terminar("ok");
          } catch (erro) {
            terminar("falhou");
          }
        });
      });
    });

    function terminar(resultado: ResultadoDoDownload): void {
      if (acabou) return;
      acabou = true;
      if (relogio) clearTimeout(relogio);
      if (resultado !== "ok") {
        try {
          pedido.destroy();
        } catch (erro) {
          /* já morreu */
        }
        limpar();
      }
      resolve(resultado);
    }

    function rearmar(): void {
      if (acabou) return;
      if (relogio) clearTimeout(relogio);
      relogio = setTimeout(() => terminar("falhou"), SEM_RESPOSTA_MS);
    }

    pedido.on("error", () => terminar("falhou"));
    rearmar();
  });

/** Tenta de novo só o que é falha de rede; arquivo apagado desiste na hora. */
const baixar = async (
  url: string,
  destino: string
): Promise<ResultadoDoDownload> => {
  for (let tentativa = 1; tentativa <= TENTATIVAS; tentativa += 1) {
    // eslint-disable-next-line no-await-in-loop
    const resultado = await baixarUmaVez(url, destino);
    if (resultado !== "falhou") return resultado;
    // eslint-disable-next-line no-await-in-loop
    if (tentativa < TENTATIVAS) await esperar(500 * tentativa);
  }
  return "falhou";
};

/* ------------------------------------------------------------------ *
 * Execução
 * ------------------------------------------------------------------ */

const executar = async (): Promise<void> => {
  if (!arquivo || !companyId || !whatsappId) {
    console.error(
      "uso: node dist/scripts/importarConversasDeCsv.js <arquivo.csv> <companyId> <whatsappId> [--corte=ISO] [--simular] [--sem-midia] [--lote=N] [--paralelo=N]"
    );
    process.exit(1);
  }
  if (!fs.existsSync(arquivo)) {
    console.error(`arquivo não encontrado: ${arquivo}`);
    process.exit(1);
  }

  const conexao = await Whatsapp.findOne({
    where: { id: whatsappId, companyId }
  });
  if (!conexao) {
    console.error(
      `a conexão ${whatsappId} não é da empresa ${companyId} — importar para a conexão errada gravaria a conversa de uma empresa dentro de outra`
    );
    process.exit(1);
  }

  if (!corte) {
    console.warn(
      "AVISO: sem --corte. Se este CRM já tem mensagens do período do backup, elas entrarão em DUPLICATA — os ids de sistemas diferentes não colidem."
    );
  }

  console.log(
    `${simular ? "[SIMULAÇÃO] " : ""}empresa ${companyId} · conexão ${whatsappId} (${conexao.name}) · arquivo ${arquivo}`
  );
  if (corte) console.log(`corte: descartando mensagem em ${corte} ou depois`);

  /* --- passada 1: números, datas e mídia -------------------------- */

  const porNumero = new Map<string, { primeira: string; n: number }>();
  const midias = new Set<string>();
  const contagem = {
    linhas: 0,
    depoisDoCorte: 0,
    antesDoDesde: 0,
    grupo: 0,
    numeroInvalido: 0,
    aImportar: 0,
    midiaNascidaMorta: 0
  };

  for (const linha of lerArquivo(arquivo)) {
    contagem.linhas += 1;
    if (corte && linha.createdAt >= corte) {
      contagem.depoisDoCorte += 1;
      continue;
    }
    if (desde && linha.createdAt < desde) {
      contagem.antesDoDesde += 1;
      continue;
    }
    const classe = classificarNumero(linha.number);
    if (classe === "grupo") {
      contagem.grupo += 1;
      continue;
    }
    if (classe === "outro") {
      contagem.numeroInvalido += 1;
      continue;
    }

    contagem.aImportar += 1;
    const atual = porNumero.get(linha.number);
    if (!atual) {
      porNumero.set(linha.number, { primeira: linha.createdAt, n: 1 });
    } else {
      if (linha.createdAt < atual.primeira) atual.primeira = linha.createdAt;
      atual.n += 1;
    }

    if (linha.mediaUrl) {
      if (ehArquivoDeErro(linha.mediaUrl)) contagem.midiaNascidaMorta += 1;
      else midias.add(linha.mediaUrl);
    }
  }

  console.log("\n=== passada 1: o que o arquivo tem ===");
  console.log(`  linhas no arquivo:             ${contagem.linhas}`);
  console.log(`  descartadas pelo corte:        ${contagem.depoisDoCorte}`);
  console.log(`  anteriores ao --desde:         ${contagem.antesDoDesde}`);
  console.log(`  descartadas (grupo):           ${contagem.grupo}`);
  console.log(`  descartadas (número inválido): ${contagem.numeroInvalido}`);
  console.log(`  a importar:                    ${contagem.aImportar}`);
  console.log(`  contatos distintos:            ${porNumero.size}`);
  console.log(`  arquivos de mídia a buscar:    ${midias.size}`);
  console.log(`  mídia já nascida morta:        ${contagem.midiaNascidaMorta}`);

  /* --- identidades: as duas grafias do 9º dígito são a MESMA pessoa --- */

  const canonico = agruparPorIdentidade(Array.from(porNumero.keys()));
  const porIdentidade = new Map<string, { primeira: string; n: number }>();
  let grafiasFundidas = 0;

  for (const [numero, faixa] of porNumero) {
    const chave = canonico.get(numero) as string;
    const atual = porIdentidade.get(chave);
    if (!atual) {
      porIdentidade.set(chave, { primeira: faixa.primeira, n: faixa.n });
    } else {
      grafiasFundidas += 1;
      if (faixa.primeira < atual.primeira) atual.primeira = faixa.primeira;
      atual.n += faixa.n;
    }
  }

  console.log(`  identidades (9º dígito juntado): ${porIdentidade.size}`);
  console.log(`  grafias fundidas:                ${grafiasFundidas}`);

  /* --- fase A: contatos ------------------------------------------- */

  const identidades = Array.from(porIdentidade.keys());
  const contatoPorIdentidade = new Map<string, number>();

  const relerContatos = async (lista: string[]): Promise<void> => {
    // Pergunta por TODAS as grafias: um número sem o 9 não acha, por igualdade,
    // o contato que já está gravado com ele — e criaria uma segunda pessoa.
    const grafias = grafiasPossiveis(lista);
    const idPorGrafia = new Map<string, number>();
    for (let i = 0; i < grafias.length; i += 500) {
      const achados = await Contact.findAll({
        where: { companyId, number: { [Op.in]: grafias.slice(i, i + 500) } },
        attributes: ["id", "number"]
      });
      achados.forEach(c => idPorGrafia.set(c.number, c.id));
    }
    lista.forEach(identidade => {
      const achado = brazilianNumberVariants(identidade)
        .map(v => idPorGrafia.get(v))
        .find(Boolean);
      if (achado) contatoPorIdentidade.set(identidade, achado);
    });
  };

  await relerContatos(identidades);
  const contatosNovos = identidades.filter(n => !contatoPorIdentidade.has(n));

  console.log("\n=== fase A: contatos ===");
  console.log(`  já existem: ${contatoPorIdentidade.size}`);
  console.log(
    `  a criar:    ${contatosNovos.length} (o backup não traz nome; entra o número)`
  );

  if (!simular && contatosNovos.length) {
    for (let i = 0; i < contatosNovos.length; i += tamanhoDoLote) {
      const fatia = contatosNovos.slice(i, i + tamanhoDoLote);
      await Contact.bulkCreate(
        fatia.map(numero => ({
          // Sem nome no backup: o número é o que se sabe. Uma segunda passada
          // preenche os nomes depois, casando por número, sem refazer nada.
          name: numero,
          number: numero,
          companyId,
          isGroup: false
        })) as any,
        { ignoreDuplicates: true }
      );
      process.stdout.write(
        `\r  criados ${Math.min(i + fatia.length, contatosNovos.length)}/${contatosNovos.length}`
      );
    }
    console.log("");
    // `ignoreDuplicates` não devolve o id de linha que já existia, então os ids
    // saem de uma releitura. Sem ela, as mensagens desses contatos seriam
    // puladas em silêncio — o pior desfecho possível aqui.
    await relerContatos(contatosNovos);
  }

  if (simular) {
    // O ensaio não cria contato, e sem um id de mentira aqui as mensagens
    // deles cairiam em "puladas por falta de contato": o resumo relataria
    // menos da metade do que a rodada real grava, que é o oposto do que uma
    // simulação serve para fazer. Id negativo para não se confundir com id
    // de verdade em lugar nenhum.
    contatosNovos.forEach((numero, i) => {
      contatoPorIdentidade.set(numero, -(i + 1));
    });
  }

  /* --- fase B: atendimentos --------------------------------------- */

  const ticketPorIdentidade = new Map<string, number>();
  let ticketsReaproveitados = 0;
  let ticketsCriados = 0;

  for (const [numero, faixa] of porIdentidade) {
    const contactId = contatoPorIdentidade.get(numero);
    if (!contactId) {
      ticketsCriados += 1;
      continue;
    }

    if (contactId < 0) {
      // Contato de mentira da simulação: não há o que procurar no banco, e o
      // atendimento que nasceria é contado com um id igualmente de mentira,
      // para as mensagens dele entrarem na conta do ensaio.
      ticketsCriados += 1;
      ticketPorIdentidade.set(numero, contactId);
      continue;
    }

    // Mesma regra do `HandleHistorySync`: ticket que já existe é REAPROVEITADO,
    // e sem tocar em status, `unreadMessages`, `lastMessage` nem `updatedAt`.
    // A conversa antiga passa a aparecer junto da real, e o atendimento de hoje
    // continua exatamente onde estava — inclusive na posição da lista, que é
    // ordenada por `updatedAt`.
    const existente = await Ticket.findOne({
      where: { contactId, companyId },
      order: [["id", "DESC"]],
      attributes: ["id"]
    });

    if (existente) {
      ticketPorIdentidade.set(numero, existente.id);
      ticketsReaproveitados += 1;
      continue;
    }

    ticketsCriados += 1;
    if (simular) continue;

    const quando = new Date(faixa.primeira);
    const novo = await Ticket.create(
      {
        contactId,
        companyId,
        whatsappId,
        // Fechado: é histórico, não fila de trabalho.
        status: "closed",
        isGroup: false,
        unreadMessages: 0,
        importedHistory: true,
        createdAt: quando,
        updatedAt: quando
      } as any,
      { silent: true }
    );
    ticketPorIdentidade.set(numero, novo.id);
  }

  console.log("\n=== fase B: atendimentos ===");
  console.log(
    `  reaproveitados (a conversa antiga entra no atendimento atual): ${ticketsReaproveitados}`
  );
  console.log(
    `  criados fechados e marcados como importados:                   ${ticketsCriados}`
  );

  /* --- fase C: mídia ---------------------------------------------- */

  const arquivoPorUrl = new Map<string, string>();
  let baixados = 0;
  let jaEstavam = 0;
  let apagados = 0;
  let falharam = 0;

  if (semMidia) {
    console.log("\n=== fase C: mídia === --sem-midia: nada será baixado");
  } else if (simular) {
    console.log(
      `\n=== fase C: mídia === [SIMULAÇÃO] ${midias.size} arquivos seriam buscados`
    );
    // O ensaio supõe que todos vêm. Sem isso, TODA mídia contaria como "não
    // sincronizada" e o resumo pintaria um estrago que não vai acontecer. O
    // número real de perdidas só se sabe na rodada de verdade: o arquivo que a
    // origem apagou responde 404, e isso não dá para prever daqui.
    midias.forEach(url => arquivoPorUrl.set(url, nomeDoArquivo(url)));
  } else {
    console.log(
      `\n=== fase C: mídia === baixando ${midias.size} arquivos em ${paralelo} vias`
    );
    if (!fs.existsSync(pastaPublica)) {
      fs.mkdirSync(pastaPublica, { recursive: true });
    }

    const lista = Array.from(midias);
    let proximo = 0;

    const via = async (): Promise<void> => {
      for (;;) {
        const indice = proximo;
        proximo += 1;
        if (indice >= lista.length) return;

        const url = lista[indice];
        const nome = nomeDoArquivo(url);
        const destino = path.join(pastaPublica, nome);

        // Já baixado numa rodada anterior: não busca de novo. É o que torna a
        // fase retomável depois de uma queda no meio de gigabytes.
        let jaTem = false;
        try {
          jaTem = fs.statSync(destino).size > 0;
        } catch (erro) {
          jaTem = false;
        }

        if (jaTem) {
          arquivoPorUrl.set(url, nome);
          jaEstavam += 1;
        } else {
          // eslint-disable-next-line no-await-in-loop
          const resultado = await baixar(url, destino);
          if (resultado === "ok") {
            arquivoPorUrl.set(url, nome);
            baixados += 1;
          } else if (resultado === "morto") {
            apagados += 1;
          } else {
            falharam += 1;
          }
        }

        const feitos = baixados + jaEstavam + apagados + falharam;
        if (feitos % 200 === 0) {
          process.stdout.write(
            `\r  ${feitos}/${lista.length} — baixados ${baixados}, já tinha ${jaEstavam}, apagados na origem ${apagados}, falharam ${falharam}`
          );
        }
      }
    };

    await Promise.all(Array.from({ length: paralelo }, () => via()));
    console.log(
      `\r  ${lista.length}/${lista.length} — baixados ${baixados}, já estavam ${jaEstavam}, apagados na origem ${apagados}, falharam ${falharam}   `
    );
  }

  /* --- fase D: o que já está no banco, para conferir por conteúdo -- */

  interface JaGravada {
    t: number;
    fromMe: boolean;
    corpo: string;
    texto: boolean;
    usado: boolean;
  }
  const jaGravadas = new Map<number, JaGravada[]>();

  if (conferirDesde) {
    // TUDO que já está no banco, importado ou não. Filtrar por
    // `importedHistory: false` aqui — como esta consulta fazia — deixaria de
    // enxergar o histórico que uma importação ANTERIOR trouxe, e o mesmo
    // trecho entraria de novo. Passou despercebido na primeira vez porque
    // naquele momento não havia histórico importado naquele período.
    const existentes = await Message.findAll({
      where: {
        companyId,
        createdAt: { [Op.gte]: new Date(conferirDesde) }
      },
      attributes: ["contactId", "createdAt", "fromMe", "body", "mediaType"]
    });
    existentes.forEach(m => {
      const lista = jaGravadas.get(m.contactId) || [];
      lista.push({
        t: new Date(m.createdAt).getTime(),
        fromMe: Boolean(m.fromMe),
        corpo: corpoParaComparar(m.body),
        texto: ehMensagemDeTexto(m.mediaType),
        usado: false
      });
      jaGravadas.set(m.contactId, lista);
    });
    console.log(
      `\n=== fase D: conferência por conteúdo a partir de ${conferirDesde} ===`
    );
    console.log(`  mensagens já no banco nesse trecho: ${existentes.length}`);
    console.log(`  contatos envolvidos:                ${jaGravadas.size}`);
  }

  /* --- passada 2: mensagens --------------------------------------- */

  const resumo = {
    gravadas: 0,
    puladasSemTicket: 0,
    puladasVazias: 0,
    puladasRepetidas: 0,
    puladasJaExistiam: 0,
    comoPlaceholder: 0,
    comAssinatura: 0,
    daIa: 0
  };

  const idsVistos = new Set<string>();
  let lote: any[] = [];

  const descarregar = async (): Promise<void> => {
    if (!lote.length) return;
    if (!simular) {
      // Sem `silent`: o `bulkCreate` do Sequelize 5 só carimba a data quando
      // ela NÃO foi informada, e aqui `createdAt` e `updatedAt` vão explícitos
      // em toda linha — são as datas do backup, e é delas que depende a ordem
      // da conversa na tela.
      await Message.bulkCreate(lote, { ignoreDuplicates: true });
    }
    resumo.gravadas += lote.length;
    lote = [];
    process.stdout.write(`\r  ${resumo.gravadas} mensagens`);
  };

  console.log("\n=== passada 2: mensagens ===");

  for (const linha of lerArquivo(arquivo)) {
    if (corte && linha.createdAt >= corte) continue;
    if (desde && linha.createdAt < desde) continue;
    if (classificarNumero(linha.number) !== "telefone") continue;

    // As duas grafias do 9º dígito caem na MESMA identidade — e, por isso, no
    // mesmo contato e no mesmo atendimento.
    const identidade = canonico.get(linha.number);
    const ticketId = identidade ? ticketPorIdentidade.get(identidade) : undefined;
    const contactId = identidade
      ? contatoPorIdentidade.get(identidade)
      : undefined;
    if (!ticketId || !contactId) {
      resumo.puladasSemTicket += 1;
      continue;
    }

    const fromMe = linha.fromMe === "true";
    const urlOriginal = linha.mediaUrl || "";
    const nomeLocal = urlOriginal ? arquivoPorUrl.get(urlOriginal) : undefined;
    const tinhaMidia = Boolean(urlOriginal);

    let mediaType = tipoDeMidia(linha.mediaType, Boolean(nomeLocal));
    if (tinhaMidia && !nomeLocal) {
      // Existia mídia na origem e o arquivo não veio: placeholder, nunca balão
      // vazio. A tela já sabe escrever "Mídia não sincronizada do histórico".
      mediaType = MIDIA_NAO_SINCRONIZADA;
      resumo.comoPlaceholder += 1;
    }

    if (!linha.body && !nomeLocal && mediaType !== MIDIA_NAO_SINCRONIZADA) {
      // Sem corpo e sem arquivo: gravar produziria uma linha em branco no meio
      // da conversa, indistinguível de defeito.
      resumo.puladasVazias += 1;
      continue;
    }

    // No trecho conferido a chave primária não protege — os ids dos dois
    // sistemas nunca colidem —, então quem protege é o conteúdo. Cada mensagem
    // do banco casa com no máximo UMA do arquivo (`usado`): sem isso, dez "ok"
    // seguidos do mesmo contato casariam todos com o mesmo "ok" já gravado e
    // nove entrariam duplicados.
    if (conferirDesde && linha.createdAt >= conferirDesde) {
      const lista = jaGravadas.get(contactId);
      if (lista && lista.length) {
        const quandoMs = new Date(linha.createdAt).getTime();
        const corpo = corpoParaComparar(linha.body);
        const ehTexto = ehMensagemDeTexto(mediaType);
        const par = lista.find(
          m =>
            !m.usado &&
            m.fromMe === fromMe &&
            (!compararTipo || m.texto === ehTexto) &&
            m.corpo === corpo &&
            Math.abs(m.t - quandoMs) <= TOLERANCIA_DE_TEMPO_MS
        );
        if (par) {
          par.usado = true;
          resumo.puladasJaExistiam += 1;
          continue;
        }
      }
    }

    const id = linha.messageId || idSintetico(linha, companyId);
    // O backup traz ids repetidos. Dentro de um mesmo lote o
    // `ON CONFLICT DO NOTHING` não os alcança — o Postgres recusa o comando
    // inteiro quando a duplicata está na própria carga —, então a segunda
    // ocorrência é descartada aqui.
    if (idsVistos.has(id)) {
      resumo.puladasRepetidas += 1;
      continue;
    }
    idsVistos.add(id);

    // A autoria que a origem do arquivo já conhece vence: o log do agente sabe
    // que a resposta é da IA. Sem ela, cai na assinatura escrita no corpo, que
    // é tudo o que o CSV do CRM oferece. Recebida nunca leva autor — quem
    // escreveu foi o cliente.
    const assinada = fromMe && temAssinaturaDeAtendente(linha.body);
    const origem = fromMe ? linha.origem || (assinada ? "user" : null) : null;
    if (origem === "user") resumo.comAssinatura += 1;
    if (origem === "ai") resumo.daIa += 1;

    const quando = new Date(linha.createdAt);
    lote.push({
      id,
      ticketId,
      contactId,
      companyId,
      body: linha.body || "",
      fromMe,
      // Histórico é conversa antiga: marcar como não lida acenderia o contador
      // de pendências de conversas respondidas há meses.
      read: true,
      mediaType,
      mediaUrl: nomeLocal,
      ack: ackDoBackup(linha.ack, fromMe),
      origin: origem,
      importedHistory: true,
      createdAt: quando,
      updatedAt: quando
    });

    if (lote.length >= tamanhoDoLote) await descarregar();
  }
  await descarregar();
  console.log("");

  /* --- relatório --------------------------------------------------- */

  console.log("\n================ RESUMO ================");
  console.log(
    `  mensagens ${simular ? "que entrariam" : "gravadas"}:  ${resumo.gravadas}`
  );
  console.log(`  mídia como "não sincronizada":        ${resumo.comoPlaceholder}`);
  console.log(`  marcadas como respondidas por pessoa: ${resumo.comAssinatura}`);
  console.log(`  marcadas como respondidas pela IA:    ${resumo.daIa}`);
  console.log(`  puladas por não ter corpo nem mídia:  ${resumo.puladasVazias}`);
  console.log(`  puladas por id repetido no arquivo:   ${resumo.puladasRepetidas}`);
  console.log(`  puladas por ja existirem (conteudo):  ${resumo.puladasJaExistiam}`);
  console.log(`  puladas por falta de contato/ticket:  ${resumo.puladasSemTicket}`);
  console.log(`  contatos criados:                     ${contatosNovos.length}`);
  console.log(`  atendimentos criados:                 ${ticketsCriados}`);
  console.log(`  atendimentos reaproveitados:          ${ticketsReaproveitados}`);
  if (!semMidia && !simular) {
    console.log(
      `  arquivos baixados:                    ${baixados} (já estavam: ${jaEstavam}, apagados na origem: ${apagados}, falharam: ${falharam})`
    );
  }
  if (simular) console.log("\n  [SIMULAÇÃO] nada foi gravado.");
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
