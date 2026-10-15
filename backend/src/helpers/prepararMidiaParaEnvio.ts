import crypto from "crypto";
import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";

import { logger } from "../utils/logger";

const execFileAsync = promisify(execFile);

/*
 * Duas coisas, feitas no caminho do upload, antes de qualquer sender:
 * encolher o vídeo grande demais e não guardar o mesmo arquivo duas vezes.
 *
 * Medido em 2026-08-28, na pasta de mídia de produção:
 *
 * | | |
 * |---|---|
 * | Pasta | 39 GB |
 * | Órfãos de envio recusado | 23,9 GB (61%) — ver `apagarUploadNaoEnviado` |
 * | **Um único vídeo de 46 MB** | **522 cópias, 23,5 GB** |
 * | mp4 órfãos acima de 16 MB | 522 de 534 (98%) |
 * | mp4 ENTREGUES acima de 16 MB | 36 de 2.437 (1%) |
 *
 * As duas medidas atacam causas diferentes do mesmo número, e é por isso que
 * andam juntas: comprimir faz o vídeo CABER (e o envio deixa de falhar), e o
 * dedup faz uma transmissão para 500 contatos custar UM arquivo em vez de 500.
 * Sem o segundo, o custo do disco continua sendo por destinatário.
 */

/**
 * O teto de vídeo da Cloud API. Não é escolha nossa: acima disso a Meta recusa
 * o upload, o envio falha e — até 2026-08-28 — o arquivo ficava no disco.
 */
export const LIMITE_DE_VIDEO_BYTES = 16 * 1024 * 1024;

/*
 * 720p, CRF 30, áudio 64k. Medido no vídeo real que tinha 522 cópias
 * (1080x1920, 10 Mbps, 38s): **47 MB → 12 MB em 6 segundos de CPU**, numa VPS
 * com load 0,17. Passa folgado no limite da Meta.
 *
 * CRF 28 devolvia 16 MB — exatamente em cima do teto, e um vídeo um pouco mais
 * longo estouraria de novo. 540p daria 7 MB e é feio demais para catálogo de
 * loja, que é o uso real aqui.
 *
 * `veryfast` porque o gargalo é o relógio de quem apertou enviar, não o
 * tamanho final: `slow` economizaria uns 10% de bytes e multiplicaria por
 * quatro a espera.
 */
const PERFIL = {
  altura: 720,
  crf: 30,
  audio: "64k"
};

/**
 * O que a Cloud API aceita como VÍDEO: mp4 e 3gpp, e só. Qualquer outro tipo —
 * o ".MOV" do iPhone (video/quicktime), mkv, avi, webm — a Meta recusa com
 * "(#100) Param file must be a file with one of the following types", e a
 * mensagem nunca sai. Medido em 2026-10-02: o atendente da IBTECH mandou três
 * vezes o "IMG_1652.MOV" (4,3 MB, bem abaixo do limite de tamanho) e as três
 * voltaram 400.
 */
const VIDEO_ACEITO_PELA_META = ["video/mp4", "video/3gpp"];

const EXTENSOES_DE_VIDEO = [
  ".mov", ".mkv", ".avi", ".webm", ".m4v", ".wmv", ".flv", ".mpg", ".mpeg", ".3g2"
];

const extensaoDe = (media: { originalname?: string; path?: string }): string =>
  path.extname(media.originalname || media.path || "").toLowerCase();

/**
 * É vídeo pelo tipo declarado — ou, quando o navegador não declarou nada útil
 * (vem vazio ou "application/octet-stream" com alguns arquivos do celular), pela
 * extensão.
 */
const ehVideo = (media: {
  mimetype?: string;
  originalname?: string;
  path?: string;
}): boolean => {
  const tipo = media.mimetype || "";
  if (tipo.startsWith("video/")) return true;
  if (tipo && tipo !== "application/octet-stream") return false;
  return EXTENSOES_DE_VIDEO.includes(extensaoDe(media));
};

/** Vídeo em formato que a Meta recusa: precisa virar mp4 antes de sair. */
export const videoPrecisaConverter = (media: {
  mimetype?: string;
  originalname?: string;
  path?: string;
}): boolean =>
  ehVideo(media) && !VIDEO_ACEITO_PELA_META.includes(media.mimetype || "");

const ehAudio = (media: { mimetype?: string }): boolean =>
  (media.mimetype || "").startsWith("audio/");

const caminhoDoFfmpeg = (): string => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
  return require("@ffmpeg-installer/ffmpeg").path;
};

/**
 * Deixa o vídeo no formato e no tamanho que a Meta aceita. Devolve `true` se
 * mexeu no arquivo.
 *
 * Faz duas coisas, pelo mesmo ffmpeg e na mesma passada:
 *
 * 1. **Converte para mp4** o que não é mp4/3gpp (o ".MOV" do iPhone, mkv...).
 *    Sempre, qualquer que seja o tamanho: não é questão de caber, é de a Meta
 *    aceitar o arquivo. O arquivo passa a se chamar ".mp4" e o `mimetype` vira
 *    "video/mp4" — é o `path` daqui que vira o `mediaUrl` da mensagem.
 * 2. **Encolhe** o mp4 acima de 16 MB.
 *
 * **Nunca lança.** Falhando, o arquivo original segue e o envio decide o que
 * fazer com ele — que é o comportamento de sempre. Vídeo entregue com menos
 * qualidade é melhor do que vídeo não entregue; vídeo não entregue ainda é
 * melhor do que erro de sistema no meio do atendimento.
 */
export const comprimirVideoSeNecessario = async (media: {
  path?: string;
  filename?: string;
  mimetype?: string;
  size?: number;
  originalname?: string;
}): Promise<boolean> => {
  if (!media?.path || !ehVideo(media)) return false;

  let tamanho: number;
  try {
    tamanho = fs.statSync(media.path).size;
  } catch {
    return false;
  }

  const converter = videoPrecisaConverter(media);
  if (!converter && tamanho <= LIMITE_DE_VIDEO_BYTES) return false;

  const destino = `${media.path}.convertido.mp4`;

  try {
    /*
     * `execFile`, nunca `exec`: o nome vem do `originalname` mandado pelo
     * navegador e o `config/upload.ts` só troca `/` e espaço — passar por
     * shell abriria injeção pelo nome de um anexo. Mesma régua do `notaDeVoz`.
     */
    await execFileAsync(caminhoDoFfmpeg(), [
      "-hide_banner",
      "-loglevel", "error",
      "-y",
      "-i", media.path,
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", String(PERFIL.crf),
      // 8 bits, 4:2:0: o HEVC/10 bits do iPhone não toca em todo aparelho, e o
      // WhatsApp só garante o H.264 comum.
      "-pix_fmt", "yuv420p",
      "-vf", `scale='min(${PERFIL.altura},iw)':-2`,
      "-c:a", "aac",
      "-b:a", PERFIL.audio,
      // Move o índice para o começo: sem isso o player só toca depois de
      // baixar o arquivo inteiro.
      "-movflags", "+faststart",
      destino
    ]);

    /*
     * O sucesso é conferido no ARQUIVO, não no código de saída: o ffmpeg sai
     * com 0 e deixa arquivo vazio em alguns erros de codec. Mesma verificação
     * que o `notaDeVoz` já faz.
     */
    const novo = fs.statSync(destino).size;
    // Só no encolhimento o resultado precisa ser MENOR: ao converter, o arquivo
    // novo é o único que a Meta aceita, ainda que maior que o original.
    if (novo === 0 || (!converter && novo >= tamanho)) {
      fs.unlinkSync(destino);
      return false;
    }

    const original = media.originalname || path.basename(media.path);
    const semExtensao = (nome: string) => nome.replace(/\.[^./\\]+$/, "");

    // Converter troca a extensão (".MOV" -> ".mp4"); encolher mantém o nome.
    const final = converter ? `${semExtensao(media.path)}.mp4` : media.path;

    fs.unlinkSync(media.path);
    fs.renameSync(destino, final);

    if (converter) {
      media.path = final;
      media.filename = path.basename(final);
      media.mimetype = "video/mp4";
      media.originalname = `${semExtensao(original)}.mp4`;
    }
    media.size = novo;

    logger.info(
      `[midia] vídeo ${converter ? "convertido para mp4" : "comprimido"}: ${original} ` +
        `${(tamanho / 1048576).toFixed(1)} MB -> ${(novo / 1048576).toFixed(1)} MB`
    );
    return true;
  } catch (err: any) {
    try {
      if (fs.existsSync(destino)) fs.unlinkSync(destino);
    } catch {
      // best-effort
    }
    logger.warn(
      `[midia] não consegui ${converter ? "converter" : "comprimir"} ${media.originalname}: ${err?.message || err}`
    );
    return false;
  }
};

/**
 * Lê a marcação de orientação (EXIF 0x0112) de um JPEG. Devolve 1 a 8, ou 1
 * quando não há marcação ou o arquivo não é JPEG.
 *
 * O celular grava a foto em pé como pixels DEITADOS mais esta marcação dizendo
 * "gire 90°". Medido em 2026-10-15 na Oficial TI (empresa 74): foto de
 * 4032x3024 com `orientation=6`. O navegador respeita a marcação e o CRM mostra
 * em pé; o WhatsApp do cliente, recebendo pela Cloud API, ignora — e a foto
 * chega deitada.
 */
export const orientacaoDoJpeg = (dados: Buffer): number => {
  if (dados.length < 4 || dados[0] !== 0xff || dados[1] !== 0xd8) return 1;

  let pos = 2;
  while (pos + 4 <= dados.length) {
    if (dados[pos] !== 0xff) return 1;
    const marcador = dados[pos + 1];
    // Início da imagem comprimida: a marcação teria vindo antes.
    if (marcador === 0xda || marcador === 0xd9) return 1;
    const tamanho = dados.readUInt16BE(pos + 2);

    if (marcador === 0xe1 && dados.toString("latin1", pos + 4, pos + 10) === "Exif\0\0") {
      const tiff = pos + 10;
      if (tiff + 8 > dados.length) return 1;
      const le = dados.toString("latin1", tiff, tiff + 2) === "II";
      const u16 = (o: number) => (le ? dados.readUInt16LE(o) : dados.readUInt16BE(o));
      const u32 = (o: number) => (le ? dados.readUInt32LE(o) : dados.readUInt32BE(o));

      const ifd = tiff + u32(tiff + 4);
      if (ifd + 2 > dados.length) return 1;
      const entradas = u16(ifd);
      for (let i = 0; i < entradas; i += 1) {
        const e = ifd + 2 + i * 12;
        if (e + 12 > dados.length) return 1;
        if (u16(e) === 0x0112) {
          const valor = u16(e + 8);
          return valor >= 1 && valor <= 8 ? valor : 1;
        }
      }
      return 1;
    }

    pos += 2 + tamanho;
  }
  return 1;
};

/**
 * O filtro do ffmpeg que deixa a foto em pé para cada orientação EXIF.
 * 1 (já em pé) não tem filtro.
 */
export const FILTRO_DA_ORIENTACAO: Record<number, string> = {
  2: "hflip",
  3: "hflip,vflip",
  4: "vflip",
  5: "transpose=0",
  6: "transpose=1",
  7: "transpose=3",
  8: "transpose=2"
};

const ehJpeg = (media: { mimetype?: string; originalname?: string; path?: string }): boolean => {
  const tipo = (media.mimetype || "").toLowerCase();
  if (tipo === "image/jpeg" || tipo === "image/jpg") return true;
  return [".jpg", ".jpeg"].includes(extensaoDe(media)) && (!tipo || tipo === "application/octet-stream");
};

/**
 * Gira de verdade os pixels da foto que só está "em pé" pela marcação EXIF, e
 * a grava sem a marcação. Devolve `true` se mexeu no arquivo.
 *
 * - **`-noautorotate`**: o ffmpeg mais novo aplica a orientação sozinho ao ler;
 *   sem a opção, uma atualização dele faria a foto girar DUAS vezes.
 * - O JPEG gerado pelo ffmpeg não carrega o EXIF de origem, então ninguém
 *   depois aplica a rotação de novo.
 * - **Nunca lança.** Falhando, a foto sai como chegou — deitada no cliente,
 *   que é o comportamento de antes, mas sai.
 */
export const endireitarFotoSeNecessario = async (media: {
  path?: string;
  mimetype?: string;
  size?: number;
  originalname?: string;
}): Promise<boolean> => {
  if (!media?.path || !ehJpeg(media)) return false;

  let orientacao = 1;
  try {
    const fd = fs.openSync(media.path, "r");
    const cabeca = Buffer.alloc(128 * 1024);
    const lidos = fs.readSync(fd, cabeca, 0, cabeca.length, 0);
    fs.closeSync(fd);
    orientacao = orientacaoDoJpeg(cabeca.subarray(0, lidos));
  } catch {
    return false;
  }

  const filtro = FILTRO_DA_ORIENTACAO[orientacao];
  if (!filtro) return false;

  const destino = `${media.path}.endireitada.jpg`;
  try {
    await execFileAsync(caminhoDoFfmpeg(), [
      "-hide_banner",
      "-loglevel", "error",
      "-y",
      "-noautorotate",
      "-i", media.path,
      "-vf", filtro,
      "-q:v", "2",
      "-frames:v", "1",
      destino
    ]);

    const novo = fs.statSync(destino).size;
    if (novo === 0) {
      fs.unlinkSync(destino);
      return false;
    }

    fs.unlinkSync(media.path);
    fs.renameSync(destino, media.path);
    media.size = novo;
    logger.info(`[midia] foto endireitada (EXIF ${orientacao}): ${media.originalname || path.basename(media.path)}`);
    return true;
  } catch (err: any) {
    try {
      if (fs.existsSync(destino)) fs.unlinkSync(destino);
    } catch {
      // best-effort
    }
    logger.warn(`[midia] não consegui endireitar ${media.originalname}: ${err?.message || err}`);
    return false;
  }
};

/**
 * Renomeia o upload para o SHA-256 do conteúdo, e descarta a cópia quando o
 * mesmo arquivo já está no disco.
 *
 * Devolve `true` quando o arquivo já existia (foi um reaproveitamento).
 *
 * **Áudio fica de fora, e não é esquecimento:** a gravação do painel é
 * convertida para `.ogg` dentro do sender, que apaga o original
 * (`SendMediaMessageOfficial`). Se dois registros dividissem esse arquivo, a
 * conversão de um apagaria a mídia do outro. E não haveria ganho: ninguém
 * grava duas vezes o mesmo áudio — o que se repete é o vídeo de campanha e a
 * foto de catálogo.
 *
 * **Nada no sistema apaga mídia de mensagem**, e é isso que torna o
 * compartilhamento seguro. Se um dia existir uma rotina que apague, ela terá
 * de conferir antes se outra mensagem aponta para o mesmo arquivo.
 */
export const deduplicarUpload = (media: {
  path?: string;
  filename?: string;
  mimetype?: string;
}): boolean => {
  if (!media?.path || ehAudio(media)) return false;

  try {
    const conteudo = fs.readFileSync(media.path);
    const hash = crypto.createHash("sha256").update(conteudo).digest("hex");

    const ext = path.extname(media.path).toLowerCase();
    const nomeNovo = `${hash.slice(0, 32)}${ext}`;
    const destino = path.join(path.dirname(media.path), nomeNovo);

    if (destino === path.resolve(media.path)) return false;

    if (fs.existsSync(destino)) {
      // Já temos este conteúdo: a cópia recém-subida não serve para nada.
      fs.unlinkSync(media.path);
      media.path = destino;
      media.filename = nomeNovo;
      logger.info(`[midia] conteúdo repetido, reaproveitando ${nomeNovo}`);
      return true;
    }

    fs.renameSync(media.path, destino);
    media.path = destino;
    media.filename = nomeNovo;
    return false;
  } catch (err: any) {
    /*
     * Nunca lança: o nome do arquivo é detalhe de armazenamento, e falhar aqui
     * não pode impedir a mensagem de sair. Sem o rename, o arquivo continua
     * com o nome antigo e tudo funciona como antes.
     */
    logger.warn(`[midia] dedup falhou: ${err?.message || err}`);
    return false;
  }
};

/**
 * O que roda no caminho do upload, na ordem que importa.
 *
 * **Comprimir e endireitar vêm ANTES de deduplicar**, senão o hash seria o do arquivo
 * original e a renomeação apontaria para um conteúdo que deixou de existir no
 * instante seguinte.
 */
export const prepararMidiaParaEnvio = async (media: {
  path?: string;
  filename?: string;
  mimetype?: string;
  size?: number;
  originalname?: string;
}): Promise<void> => {
  await comprimirVideoSeNecessario(media);
  await endireitarFotoSeNecessario(media);
  deduplicarUpload(media);
};
