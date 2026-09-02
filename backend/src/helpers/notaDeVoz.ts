import fs from "fs";
import path from "path";
import { execFile } from "child_process";
import ffmpegPath from "@ffmpeg-installer/ffmpeg";
import { logger } from "../utils/logger";

/**
 * Nota de voz (a bolinha com a onda) e arquivo de áudio são mensagens
 * DIFERENTES para o WhatsApp, e a diferença é visível para o cliente: a nota de
 * voz baixa sozinha, mostra a foto de quem falou, tem ícone de microfone e é
 * transcrita. O arquivo de áudio chega como anexo, com cara de "áudio
 * encaminhado".
 *
 * Para sair como nota de voz no canal oficial são DUAS exigências da Meta, e
 * até 2026-08-18 falhavam as duas:
 *
 * 1. o arquivo tem de ser **Ogg com codec OPUS, mono** — MP3 nunca vira nota de
 *    voz, em nenhuma circunstância;
 * 2. o envio tem de levar **`voice: true`** dentro do objeto `audio`.
 *
 * O gravador do painel produz MP3 (`mic-recorder-to-mp3`) e o navegador não
 * ajuda: o Chrome não grava Ogg/Opus, só WebM/Opus. Por isso a conversão é
 * feita aqui, no servidor, onde o formato final é escolhido de uma vez para
 * todos os navegadores.
 */

/**
 * O `ffmpeg` vem do pacote `@ffmpeg-installer/ffmpeg`, que já estava no projeto
 * (o canal Baileys o usa há tempos). É um build estático com `libopus`
 * compilado, e roda no `node:20-alpine` da imagem — conferido no container de
 * produção. Não confunda com o `puppeteer` e o `sharp`, que estão no
 * package.json e NÃO funcionam lá.
 */
const TIMEOUT_MS = 60000;

/**
 * O nome que o gravador do painel dá ao arquivo. É assim que se sabe que o
 * áudio foi FALADO ali e não anexado pelo clipe — e a distinção importa: um
 * arquivo de áudio que o atendente anexa deve continuar chegando como arquivo.
 *
 * A convenção não é nova: o canal Baileys decide o `ptt` por ela desde sempre.
 * Está aqui para os dois canais fazerem a mesma pergunta do mesmo jeito.
 */
export const ehGravacaoDoPainel = (nomeOriginal?: string): boolean =>
  (nomeOriginal || "").includes("audio-record-site");

/**
 * O texto que fica na mensagem de mídia: a legenda, se houver.
 *
 * Sem legenda, o nome do arquivo é um bom texto para o que a pessoa ESCOLHEU
 * enviar — "orcamento.pdf" diz alguma coisa no balão e no card da lista. Para
 * a gravação do painel ele não diz nada: o gravador batiza o arquivo de
 * `audio-record-site-1787322308454.mp3`, e era isso que aparecia embaixo do
 * player e como prévia da conversa na fila de atendimentos.
 *
 * Vazio é o mesmo que o áudio RECEBIDO já produz hoje — conferido em produção:
 * 153 atendimentos cujo último evento é um áudio do cliente estão com o card
 * em branco. Inventar aqui um rótulo que o recebido não tem faria a mesma
 * coisa aparecer de dois jeitos na mesma lista.
 */
export const corpoDaMidia = (
  legenda?: string,
  nomeOriginal?: string,
  /**
   * Quem já sabe que isto é nota de voz diz aqui, em vez de deixar a convenção
   * do nome do arquivo decidir.
   *
   * Existe para o áudio GUARDADO — a biblioteca de mídia do funil, cujo nome
   * não é `audio-record-site`. Sem isto, um passo de áudio sem legenda
   * voltaria a escrever o nome do arquivo embaixo do player, que é exatamente
   * o defeito corrigido em 2026-08-21, entrando por uma porta nova.
   */
  ehVoz?: boolean
): string => {
  const ehGravacao = ehVoz || ehGravacaoDoPainel(nomeOriginal);

  /*
   * O painel MANDAVA o nome do arquivo como legenda (`formData.append("body",
   * filename)`), e era essa a causa real: legenda vence o nome, então tratar
   * só o fallback não mudava nada. Corrigido no frontend em 2026-08-21.
   *
   * A guarda fica porque o navegador do atendente pode estar com o bundle
   * antigo por dias — aba aberta não recarrega sozinha. Sem ela, a correção só
   * valeria para quem desse F5, e o defeito continuaria aparecendo sem
   * ninguém entender por quê.
   *
   * Só quando a legenda é EXATAMENTE o nome do arquivo: quem digitou uma
   * legenda de verdade continua sendo respeitado.
   */
  if (ehGravacao && legenda === nomeOriginal) return "";

  if (legenda) return legenda;
  return ehGravacao ? "" : nomeOriginal || "";
};

/**
 * Converte um áudio para Ogg/Opus mono, o formato de nota de voz do WhatsApp.
 * Devolve o caminho do arquivo novo, ou **null** se a conversão falhar.
 *
 * Null não é erro: quem chama segue com o arquivo original e a mensagem sai
 * como arquivo de áudio. Áudio entregue com a aparência errada é melhor do que
 * áudio não entregue.
 */
export const converterParaNotaDeVoz = async (
  caminhoDeEntrada: string
): Promise<string | null> => {
  const destino = path.join(
    path.dirname(caminhoDeEntrada),
    `${path.basename(
      caminhoDeEntrada,
      path.extname(caminhoDeEntrada)
    )}-voz.ogg`
  );

  try {
    await new Promise<void>((resolve, reject) => {
      // execFile, e não exec: o nome do arquivo vem do `originalname` enviado
      // pelo navegador (ver config/upload.ts), então passar por shell abriria
      // injeção de comando pelo nome de um anexo.
      execFile(
        ffmpegPath.path,
        [
          "-i",
          caminhoDeEntrada,
          "-vn",
          "-c:a",
          "libopus",
          // 24 kbps mono é a faixa de voz do WhatsApp: 30s de fala saem com
          // ~96 KB, bem abaixo dos 512 KB acima dos quais o cliente troca o
          // botão de tocar por um de baixar.
          "-b:a",
          "24k",
          "-ac",
          "1",
          // Opus opera internamente a 48 kHz; qualquer outra taxa seria
          // reamostrada de novo dentro do codec.
          "-ar",
          "48000",
          "-application",
          "voip",
          "-f",
          "ogg",
          "-y",
          destino
        ],
        { timeout: TIMEOUT_MS },
        erro => (erro ? reject(erro) : resolve())
      );
    });

    // O ffmpeg sai com 0 e deixa arquivo vazio em alguns erros de codec, então
    // o sucesso é conferido no arquivo, não no código de saída.
    if (!fs.existsSync(destino) || fs.statSync(destino).size === 0) {
      throw new Error("o ffmpeg não produziu o arquivo");
    }

    return destino;
  } catch (err) {
    logger.warn(
      `Não foi possível converter o áudio em nota de voz (${caminhoDeEntrada}): ${err}`
    );

    // Meia conversão em disco viraria um .ogg quebrado servido pelo painel.
    try {
      if (fs.existsSync(destino)) fs.unlinkSync(destino);
    } catch {
      // nada a fazer — o arquivo não existir é o estado que se queria
    }

    return null;
  }
};
