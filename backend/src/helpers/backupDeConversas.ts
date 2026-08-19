/**
 * As regras de leitura e tradução de um backup de conversas exportado de OUTRO
 * CRM (CSV com uma linha por mensagem).
 *
 * Elas moram aqui, e não dentro do script, por dois motivos: o script tem
 * efeito no banco assim que é carregado — importá-lo num teste rodaria uma
 * importação —, e são estas regras, não o laço que grava, que decidem se a
 * conversa entra certa ou errada. É onde vale gastar teste.
 *
 * Quem usa: `scripts/importarConversasDeCsv.ts`.
 */
import fs from "fs";
import crypto from "crypto";
import { StringDecoder } from "string_decoder";
import { brazilianNumberVariants } from "./numeroBrasileiro";

/** Uma linha do CSV, com os nomes de coluna que o arquivo traz. */
export interface LinhaDoBackup {
  number: string;
  ticket_id: string;
  createdAt: string;
  ack: string;
  fromMe: string;
  body: string;
  mediaType: string;
  mediaUrl: string;
  messageId: string;
  originalName: string;
  /**
   * Autoria que a ORIGEM do arquivo já conhece. O log do agente sabe que a
   * resposta é da IA; o CSV do CRM não sabe de nada e deixa isto vazio, e aí
   * quem decide é a assinatura no corpo.
   */
  origem?: string;
}

/**
 * A data como o Postgres do Supabase exporta: `2026-08-12 00:05:23.985643+00`.
 *
 * **O `+00` sozinho não é ISO válido** — `Date.parse` devolve `NaN`, e qualquer
 * comparação com `NaN` é falsa. Foi assim que uma conferência inteira deste
 * arquivo deu "zero em comum" com a produção, sem erro em lugar nenhum: os dois
 * lados estavam certos e só a data não era legível. Por isso a normalização é
 * explícita, e data ilegível vira string vazia em vez de virar hoje.
 */
export const dataDoAgente = (valor: string): string => {
  const texto = String(valor || "").trim();
  if (!texto) return "";
  const iso = texto.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toISOString();
};

/**
 * Lê o export do histórico do AGENTE DE IA (a tabela do Supabase), traduzindo
 * para o mesmo formato do CSV do CRM — assim o importador é um só.
 *
 * Colunas: `id, telefone, role, content, datahora, cliente_id`.
 *
 * O que este arquivo NÃO tem, e por isso não se inventa:
 *
 * - **Id de mensagem.** Sai vazio e o importador gera o determinístico.
 * - **Mídia.** É só texto; foto que o cliente mandou não está aqui.
 * - **`ack`.** Enviada entra como **2 ("enviada")**, não 3: sabe-se que o
 *   agente mandou, não que a operadora entregou. Recebida é 0, como no resto
 *   do sistema.
 *
 * `role: "assistant"` é a IA respondendo — daí `origem: "ai"`, que na conversa
 * vira o selo do robô. É informação que este arquivo tem e o CSV do CRM não.
 */
export function* lerCsvDoAgente(caminho: string): Generator<LinhaDoBackup> {
  for (const linha of lerCsv(caminho)) {
    const bruto = linha as any;
    const fromMe = bruto.role === "assistant";
    yield {
      number: String(bruto.telefone || "").replace(/\D/g, ""),
      // Só serve de semente para o id determinístico; o atendimento é
      // resolvido pelo contato, como em todo o resto do importador.
      ticket_id: String(bruto.id || ""),
      createdAt: dataDoAgente(bruto.datahora),
      ack: fromMe ? "2" : "0",
      fromMe: fromMe ? "true" : "false",
      body: bruto.content || "",
      mediaType: "text",
      mediaUrl: "",
      messageId: "",
      originalName: "",
      origem: fromMe ? "ai" : undefined
    };
  }
}

/**
 * Lê o CSV em streaming, campo a campo.
 *
 * **Não corta por linha.** O corpo da mensagem contém quebra de linha — a
 * assinatura do atendente vem numa linha e o texto na seguinte —, e um `split`
 * por "\n" partiria dezenas de milhares de mensagens no meio, transformando o
 * resto de cada uma em colunas inventadas.
 *
 * **Não decodifica cada pedaço do buffer isoladamente.** Um caractere acentuado
 * que caia em cima da fronteira de 1 MB viraria "�"; quem guarda o pedaço
 * incompleto para o próximo é o `StringDecoder`.
 */
export function* lerCsv(caminho: string): Generator<LinhaDoBackup> {
  const fd = fs.openSync(caminho, "r");
  const buffer = Buffer.alloc(1 << 20);
  const decodificador = new StringDecoder("utf8");

  let cabecalho: string[] | null = null;
  let campo = "";
  let linha: string[] = [];
  let dentroDeAspas = false;

  const entregar = (): LinhaDoBackup | null => {
    linha.push(campo);
    campo = "";
    const atual = linha;
    linha = [];
    if (!cabecalho) {
      cabecalho = atual;
      return null;
    }
    const objeto: any = {};
    cabecalho.forEach((chave, i) => {
      objeto[chave] = atual[i] === undefined ? "" : atual[i];
    });
    return objeto as LinhaDoBackup;
  };

  try {
    for (;;) {
      const lido = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (lido <= 0) break;
      const texto = decodificador.write(buffer.subarray(0, lido));
      for (let i = 0; i < texto.length; i += 1) {
        const c = texto[i];
        if (dentroDeAspas) {
          if (c === '"') {
            if (texto[i + 1] === '"') {
              campo += '"';
              i += 1;
            } else {
              dentroDeAspas = false;
            }
          } else {
            campo += c;
          }
        } else if (c === '"') {
          dentroDeAspas = true;
        } else if (c === ",") {
          linha.push(campo);
          campo = "";
        } else if (c === "\n") {
          const registro = entregar();
          if (registro) yield registro;
        } else if (c !== "\r") {
          campo += c;
        }
      }
    }
  } finally {
    fs.closeSync(fd);
  }

  if (campo !== "" || linha.length) {
    const registro = entregar();
    if (registro) yield registro;
  }
}

/**
 * O que é aquele `number`.
 *
 * "grupo" é o resto de um grupo do WhatsApp: jid no formato
 * `<numero>-<timestamp>`, às vezes com um sufixo `__deleted__<id>` que o CRM de
 * origem colava ao apagar. Grupo não existe na Cloud API (doc da Meta, e a
 * seção de Coexistência do CLAUDE.md), então importar isso criaria um contato
 * com o qual ninguém consegue conversar, a partir de um identificador que já
 * vinha corrompido.
 */
export const classificarNumero = (
  numero: string
): "telefone" | "grupo" | "outro" => {
  const valor = String(numero || "").trim();
  if (!valor) return "outro";
  if (valor.indexOf("__deleted__") >= 0 || valor.indexOf("-") >= 0) {
    return "grupo";
  }
  if (/^\d{11,20}$/.test(valor)) return "telefone";
  return "outro";
};

/**
 * Junta as duas grafias do mesmo celular numa identidade só, e devolve
 * `número → número canônico`.
 *
 * **É a única defesa contra contato duplicado nesta importação.** O índice
 * único de `Contacts` é `(number, companyId)`, então `559233008264` e
 * `5592933008264` passam os dois: viram duas pessoas, e a conversa do mesmo
 * cliente racha em duas — exatamente o defeito que já custou uma mesclagem de
 * 43 pares em 2026-07-17.
 *
 * Medido no backup do Igor - IBTECH: **20 pares** dentro do próprio arquivo, e
 * mais 6 números que só casam com um contato existente pela variante.
 *
 * A regra do 9º dígito não é reescrita aqui — vem de `numeroBrasileiro`, a
 * mesma que o `CreateOrUpdateContactService` usa desde 2026-07-17. Duas
 * implementações divergiriam justamente nos números em que discordassem, sem
 * erro em lugar nenhum.
 *
 * A lista é ordenada antes de agrupar para o resultado não depender da ordem do
 * arquivo: assim a grafia canônica é sempre a mesma entre uma rodada e outra —
 * e, na prática, é a **sem o 9**, que é como 98% dos contatos desta base já
 * estão gravados.
 */
export const agruparPorIdentidade = (
  numeros: string[]
): Map<string, string> => {
  const canonicoPorNumero = new Map<string, string>();
  const canonicoPorVariante = new Map<string, string>();

  Array.from(new Set(numeros))
    .sort()
    .forEach(numero => {
      const variantes = brazilianNumberVariants(numero);
      const jaVisto = variantes
        .map(v => canonicoPorVariante.get(v))
        .find(Boolean);
      const canonico = jaVisto || numero;
      canonicoPorNumero.set(numero, canonico);
      variantes.forEach(v => {
        if (!canonicoPorVariante.has(v)) canonicoPorVariante.set(v, canonico);
      });
    });

  return canonicoPorNumero;
};

/**
 * Todas as grafias sob as quais um contato já pode estar gravado no banco.
 * É por elas que a busca pergunta, senão o número sem o 9 não acha o contato
 * que foi criado com ele.
 */
export const grafiasPossiveis = (numeros: string[]): string[] =>
  Array.from(new Set(numeros.flatMap(n => brazilianNumberVariants(n))));

/**
 * A escala de `ack` da origem é a mesma daqui em 1..4 — as duas descendem do
 * Baileys. A única diferença é a FALHA: lá é `-1`, aqui é `0` (ver "A escala de
 * ack é UMA" no CLAUDE.md). Recebida é sempre 0, como o resto do sistema faz.
 *
 * Não se inventa `failureReason` para as falhas: o backup não traz o motivo, e
 * a tela desenha o bloqueio vermelho sem ele — a mesma regra que já valia para
 * toda falha anterior a 2026-08-17.
 */
export const ackDoBackup = (ack: string, fromMe: boolean): number => {
  if (!fromMe) return 0;
  const valor = Number(ack);
  if (!Number.isFinite(valor)) return 0;
  if (valor < 0) return 0;
  if (valor > 5) return 5;
  return valor;
};

const TIPOS_DE_IMAGEM = ["image", "sticker", "image/jpeg", "image/png"];
const TIPOS_DE_VIDEO = ["video", "video/mp4"];
const TIPOS_DE_AUDIO = ["audio", "audio/ogg", "audio/mpeg", "ptt"];

/**
 * Traduz o `mediaType` da origem para o que o `MessagesList` sabe desenhar:
 * `image`, `audio`, `video`; qualquer outra coisa com arquivo vira anexo para
 * baixar, e sem arquivo vira `conversation` (texto puro).
 *
 * Figurinha entra como imagem, igual ao webhook oficial já faz — a tela não tem
 * caso para "sticker" e o balão sairia vazio.
 */
export const tipoDeMidia = (mediaType: string, temArquivo: boolean): string => {
  const tipo = String(mediaType || "").toLowerCase();
  if (!temArquivo) return "conversation";
  if (TIPOS_DE_IMAGEM.indexOf(tipo) >= 0) return "image";
  if (TIPOS_DE_VIDEO.indexOf(tipo) >= 0) return "video";
  if (TIPOS_DE_AUDIO.indexOf(tipo) >= 0) return "audio";
  return tipo || "application";
};

/**
 * O CRM de origem gravava a resposta do servidor mesmo quando o download
 * falhava, e batizava o arquivo pelo `content-type` que voltou. O resultado são
 * milhares de "vídeos" com extensão `.html-charsetutf-8` que, sondados um a um,
 * respondem `text/html` — são páginas de erro.
 *
 * Baixar isso encheria a conversa de balões de vídeo que não tocam. Tratá-los
 * como mídia perdida é mais honesto, e evita gigabytes de download inútil.
 */
export const ehArquivoDeErro = (url: string): boolean =>
  /\.html?[-.]?charset/i.test(String(url || ""));

/**
 * O nome com que o arquivo é gravado em `public/`.
 *
 * **Na raiz de `public/`, nunca em subpasta**: o getter de `Message.mediaUrl`
 * monta a URL a partir do nome puro, e arquivo em subpasta some da tela sem
 * erro nenhum (CLAUDE.md, seção da O.S.).
 *
 * O nome ganha um prefixo do hash da URL porque o nome de origem se repete
 * entre pastas do storage antigo: sem isso um arquivo sobrescreveria o outro, e
 * a imagem de uma conversa apareceria dentro de outra.
 */
export const nomeDoArquivo = (url: string): string => {
  const ultimo = String(url).split("/").pop() || "arquivo";
  let bruto: string;
  try {
    bruto = decodeURIComponent(ultimo);
  } catch (erro) {
    bruto = ultimo;
  }
  const limpo = bruto.replace(/[^\w.-]/g, "_").slice(-80);
  const hash = crypto.createHash("sha1").update(url).digest("hex").slice(0, 8);
  return `hist-${hash}-${limpo}`;
};

/**
 * Id da mensagem que veio sem id no backup.
 *
 * Determinístico de propósito: um `uuid` faria cada rodada gravar as mesmas
 * mensagens de novo, e a segunda importação duplicaria justamente as linhas que
 * não têm como ser reconhecidas pela chave primária.
 */
export const idSintetico = (
  linha: Pick<LinhaDoBackup, "ticket_id" | "createdAt" | "fromMe" | "body">,
  companyId: number
): string => {
  const semente = [
    companyId,
    linha.ticket_id,
    linha.createdAt,
    linha.fromMe,
    linha.body
  ].join("|");
  return `import-${crypto.createHash("sha1").update(semente).digest("hex")}`;
};

/**
 * A janela em que a mesma mensagem, gravada pelos dois sistemas, ainda é
 * considerada a mesma.
 *
 * Os dois receberam do WhatsApp com segundos de diferença, então bastaria
 * pouco; 3 minutos é folga deliberada. Errar para o lado largo **pula** uma
 * mensagem que talvez fosse nova; errar para o lado estreito **duplica** na
 * conversa, que é o defeito que o usuário vê.
 */
export const TOLERANCIA_DE_TEMPO_MS = 180000;

/**
 * O corpo reduzido ao que dá para comparar entre dois sistemas diferentes.
 *
 * A assinatura do atendente (`*Nome*:` e o texto na linha seguinte) sai: o CRM
 * antigo a escrevia dentro do corpo e o atual não, então a MESMA mensagem tem
 * textos diferentes nos dois lados. Sem tirar, nada casaria e tudo entraria
 * duplicado.
 *
 * Espaço é colapsado e a caixa é ignorada porque quebra de linha e maiúscula
 * variam com o caminho por onde a mensagem passou. Corta em 120 caracteres:
 * o suficiente para distinguir, e o bastante para não gastar memória com 6 mil
 * mensagens em índice.
 */
export const corpoParaComparar = (body: string): string =>
  String(body || "")
    .replace(/^\*[^*\n]{1,60}\*:\n/, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .slice(0, 120);

/**
 * Texto ou mídia — a única distinção de tipo que sobrevive à comparação entre
 * dois sistemas.
 *
 * Comparar o `mediaType` exato não serve: a mesma foto é `image` de um lado e
 * pode ser `media_placeholder` do outro, quando o arquivo não veio. Duas
 * classes bastam para o que importa — impedir que um texto case com um áudio
 * só porque os dois ficaram perto no relógio.
 */
export const ehMensagemDeTexto = (mediaType: string): boolean => {
  const tipo = String(mediaType || "").toLowerCase();
  return (
    !tipo ||
    tipo === "conversation" ||
    tipo === "chat" ||
    tipo === "text" ||
    tipo === "extendedtextmessage"
  );
};

/**
 * O CRM de origem escrevia a assinatura do atendente no começo do corpo — o
 * nome entre asteriscos, dois pontos, e o texto na linha seguinte. É a única
 * autoria que existe neste arquivo, e nenhum daqueles nomes é usuário deste CRM.
 *
 * Por isso o corpo fica COMO ESTÁ (o nome continua legível na conversa) e a
 * mensagem é marcada só como `user`, que o selo lê como "respondida por uma
 * pessoa, pelo CRM". É exatamente o que se sabe: vincular um `userId` sem o
 * nome cadastrado apontaria para a pessoa errada.
 */
/**
 * O nome que está na assinatura, ou `null` quando não há assinatura nenhuma.
 *
 * Quem pergunta "isto foi escrito por uma pessoa?" e quem pergunta "por QUEM?"
 * têm de usar a mesma régua. Com duas expressões separadas elas divergiriam
 * justamente nos casos de borda — a mensagem seria contada como humana e o
 * nome não seria encontrado, deixando o atendimento sem atendente sem que
 * nada acusasse.
 */
export const nomeNaAssinatura = (body: string): string | null => {
  const achado = /^\*([^*\n]{1,60})\*:\n/.exec(String(body || ""));
  return achado ? achado[1].trim() : null;
};

export const temAssinaturaDeAtendente = (body: string): boolean =>
  nomeNaAssinatura(body) !== null;
