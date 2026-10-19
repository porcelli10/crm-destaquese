/**
 * As levas de fotos e vídeos mandadas de uma vez, como o WhatsApp Web as
 * agrupa: mensagens de mídia SEGUIDAS, do mesmo lado da conversa, com no
 * máximo alguns minutos entre uma e outra. Qualquer texto no meio quebra a
 * leva.
 *
 * Devolve um mapa índice-da-ÚLTIMA-mensagem → ids da leva, porque é embaixo
 * da última que o botão "Baixar todas" aparece. Leva de uma foto só não entra:
 * para uma, já existe o download da própria foto.
 */

const TIPOS = ["image", "video"];
export const INTERVALO_MAXIMO_MS = 5 * 60 * 1000;

const ehMidia = (m) =>
  !!m && TIPOS.includes(m.mediaType) && !!m.mediaUrl && !m.isDeleted;

export const gruposDeMidia = (mensagens) => {
  const grupos = {};
  let atual = [];
  let inicio = -1;

  const fechar = (fimIndex) => {
    if (atual.length >= 2) grupos[fimIndex] = atual.map((m) => m.id);
    atual = [];
    inicio = -1;
  };

  (mensagens || []).forEach((m, i) => {
    const anterior = atual[atual.length - 1];
    const continua =
      ehMidia(m) &&
      anterior &&
      Boolean(anterior.fromMe) === Boolean(m.fromMe) &&
      Math.abs(new Date(m.createdAt) - new Date(anterior.createdAt)) <=
        INTERVALO_MAXIMO_MS;

    if (continua) {
      atual.push(m);
      return;
    }

    if (atual.length) fechar(inicio + atual.length - 1);
    if (ehMidia(m)) {
      atual = [m];
      inicio = i;
    }
  });
  if (atual.length) fechar(inicio + atual.length - 1);

  return grupos;
};

export default gruposDeMidia;
