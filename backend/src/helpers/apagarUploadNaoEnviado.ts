import fs from "fs";
import path from "path";

import Message from "../models/Message";
import { logger } from "../utils/logger";

/*
 * Apaga o arquivo que o multer gravou quando o envio NÃO aconteceu.
 *
 * ## Por que isto existe, e o tamanho do estrago que ele evita
 *
 * O upload é gravado em `public/` ANTES de qualquer coisa (é o multer, no
 * middleware), e o registro em `Messages` só nasce DEPOIS que a Meta aceita —
 * ver a ordem em `SendMediaMessageOfficial`: `uploadOfficialMedia`,
 * `sendOfficialMedia`, e só então o `CreateMessageService`. Recusado o envio,
 * a exceção sobe, a mensagem nunca é criada e **o arquivo fica no disco para
 * sempre**, sem nenhuma linha do banco apontando para ele.
 *
 * Medido em 2026-08-28, antes da correção: **901 arquivos órfãos ocupando
 * 24 GB — 61% da pasta de mídia inteira**. E não era um acidente único: eram 60
 * a 115 arquivos novos por dia.
 *
 * A causa tem nome. O limite de vídeo da Cloud API é **16 MB**, e entre os
 * órfãos **522 dos 534 mp4 (98%) passavam disso**, contra 1% entre os que
 * foram entregues. Um único vídeo de 46 MB tinha **522 cópias, somando
 * 23,5 GB** — cada tentativa de reenvio deixando mais uma para trás.
 *
 * É a mesma armadilha que o `UserAvatarService` já evitava do outro lado:
 * "a permissão é conferida antes de mexer em arquivo, senão cada recusa
 * deixaria o upload do multer largado em public/".
 *
 * ## Nunca lança
 *
 * Ele roda no `catch` de um envio que já falhou. Um erro AQUI trocaria a
 * mensagem de erro real — a que diz ao atendente por que a mídia não saiu —
 * por uma falha de sistema de arquivos, que não ajuda ninguém.
 */

export const PASTA_PUBLICA = path.resolve(__dirname, "..", "..", "public");

/**
 * O caminho de um arquivo que mora na RAIZ de `public/`.
 *
 * Existe porque quem guarda o NOME do arquivo (`Messages.mediaUrl`,
 * `MediaAssets.fileName`, `Users.profilePicUrl`) precisa reconstruir o
 * caminho para mexer no disco — e `path.resolve` sobre um nome solto resolve
 * contra o `cwd` do processo, que em produção é `/app` e não a pasta pública.
 * O efeito seria silencioso: a guarda logo abaixo recusa e o arquivo nunca é
 * apagado.
 *
 * O `basename` não é zelo: o nome vem de dado gravado, e sem ele um valor
 * estranho no banco escaparia da pasta de mídia.
 */
export const caminhoNaPastaPublica = (nomeDoArquivo?: string | null): string | null =>
  nomeDoArquivo ? path.join(PASTA_PUBLICA, path.basename(nomeDoArquivo)) : null;

/**
 * Devolve `true` só quando apagou de verdade — é o que o log usa para não
 * anunciar uma limpeza que não aconteceu.
 *
 * Arquivo que já não existe é caso NORMAL, não erro: a conversão para nota de
 * voz apaga o original assim que o `.ogg` fica pronto (ver `notaDeVoz`), então
 * numa falha depois disso o `media.path` do controller já não está lá.
 *
 * > O que fica de fora, e é de propósito: nesse caso de nota de voz, quem
 * > sobra é o `.ogg` convertido, cujo caminho só o sender conhece. São ~96 KB
 * > contra os 46 MB de um vídeo — cobri-lo exigiria os 10 senders devolverem o
 * > caminho final, e não paga o preço.
 */
export const apagarUploadNaoEnviado = (caminho?: string | null): boolean => {
  if (!caminho) return false;

  const alvo = path.resolve(caminho);

  /*
   * Só dentro de `public/`. O nome do arquivo vem do `originalname` mandado
   * pelo navegador, e o `config/upload.ts` só troca `/` e espaço — um valor
   * hostil não pode virar um `unlink` em qualquer lugar do disco. Mesma régua
   * do `basename` no PDF da conversa e na transcrição.
   */
  if (alvo !== PASTA_PUBLICA && !alvo.startsWith(PASTA_PUBLICA + path.sep)) {
    logger.warn(
      `[upload] recusei apagar fora da pasta pública: ${alvo}`
    );
    return false;
  }

  try {
    if (!fs.existsSync(alvo)) return false;
    fs.unlinkSync(alvo);
    return true;
  } catch (err: any) {
    logger.warn(
      `[upload] não consegui apagar ${path.basename(alvo)}: ${err?.message || err}`
    );
    return false;
  }
};

/**
 * O envio falhou: limpa o arquivo e registra o que aconteceu.
 *
 * O log leva o TAMANHO porque é ele que separa "um jpeg de 80 KB não saiu" de
 * "um vídeo de 46 MB não saiu pela décima vez" — e era a segunda situação que
 * enchia o disco sem ninguém perceber.
 */
export const limparMidiaDoEnvioFalho = async (
  media: { path?: string; originalname?: string } | null | undefined,
  motivo: string
): Promise<void> => {
  if (!media?.path) return;

  /*
   * NUNCA apagar arquivo que outra mensagem já usa.
   *
   * Desde que o upload passou a ser deduplicado por hash de conteúdo (ver
   * `prepararMidiaParaEnvio`), dois registros podem apontar para o MESMO
   * arquivo: o vídeo que a loja manda para 500 contatos é um só em disco.
   * Sem esta conferência, o 501º envio falhando apagaria a mídia dos 500
   * que deram certo — e o sintoma seria imagem quebrada em conversa antiga,
   * longe de quem clicou. É a mesma classe de estrago dos 4.792 arquivos
   * perdidos antes do bind mount.
   */
  const nome = path.basename(media.path);

  try {
    const emUso = await Message.count({ where: { mediaUrl: nome } });
    if (emUso > 0) {
      logger.info(
        `[upload] ${nome} continua em uso por ${emUso} mensagem(ns) — não apagado`
      );
      return;
    }
  } catch (err: any) {
    /*
     * Na dúvida, NÃO apaga. Um arquivo órfão a mais custa disco; apagar o
     * que ainda é referenciado custa a mídia de uma conversa.
     */
    logger.warn(
      `[upload] não consegui conferir se ${nome} está em uso: ${err?.message || err}`
    );
    return;
  }

  let tamanho = 0;
  try {
    tamanho = fs.statSync(media.path).size;
  } catch {
    // Sem tamanho o log fica mais pobre, e só.
  }

  if (apagarUploadNaoEnviado(media.path)) {
    logger.info(
      `[upload] envio falhou e o arquivo foi removido: ` +
        `${media.originalname || path.basename(media.path)} ` +
        `(${(tamanho / 1048576).toFixed(1)} MB) — ${motivo}`
    );
  }
};
