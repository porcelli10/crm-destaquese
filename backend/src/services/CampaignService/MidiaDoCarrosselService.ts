import path from "path";

import Whatsapp from "../../models/Whatsapp";
import { cacheDaMidiaValido } from "./MidiaDoCabecalhoService";
import {
  ArquivoDoCard,
  subirArquivoDoCard
} from "../TemplateServices/PrepararCarrosselService";

/**
 * A mídia de cada card do carrossel de uma campanha, subida à Meta UMA vez e
 * reaproveitada em todos os contatos — a mesma razão do cabeçalho
 * (`MidiaDoCabecalhoService`): dez mil contatos com 10 cards seriam cem mil
 * uploads.
 *
 * Em memória, e não numa coluna: são até 10 ids por canal, e os disparos do
 * mesmo canal chegam em paralelo — uma coluna JSON escrita por vários jobs ao
 * mesmo tempo perderia entradas. O preço é subir de novo os cards depois de um
 * reinício do backend, uma vez por campanha. A chave é conexão + arquivo: o id
 * da Meta vale para o número que subiu, e trocar a imagem do card troca o
 * arquivo.
 */
const guardadas = new Map<string, { mediaId: string; em: Date }>();
const emVoo = new Map<string, Promise<string>>();

export const midiaDoCardEmCache = async (
  whatsapp: Whatsapp,
  arquivo: ArquivoDoCard,
  indice: number
): Promise<string> => {
  const chave = `${whatsapp.id}:${path.basename(arquivo.nomeNoDisco)}`;

  const guardada = guardadas.get(chave);
  if (guardada && cacheDaMidiaValido(guardada.mediaId, guardada.em)) {
    return guardada.mediaId;
  }

  const pendente = emVoo.get(chave);
  if (pendente) return pendente;

  const subida = subirArquivoDoCard(whatsapp, arquivo, indice).then(mediaId => {
    guardadas.set(chave, { mediaId, em: new Date() });
    return mediaId;
  });
  emVoo.set(chave, subida);
  try {
    return await subida;
  } finally {
    emVoo.delete(chave);
  }
};

/** Só para os testes. */
export const limparMidiasDoCarrossel = (): void => {
  guardadas.clear();
  emVoo.clear();
};
