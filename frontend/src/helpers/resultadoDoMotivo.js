/**
 * Como o resultado de um motivo de finalização é escrito na tela.
 *
 * Os valores (`ganho`, `perda`, `neutro`) são validados no backend
 * (`helpers/resultadoDoMotivo.ts`, que é quem grava); aqui fica só o rótulo em
 * português e a cor — a mesma divisão já usada pela plataforma de origem.
 *
 * Uma implementação para o cadastro de motivos e para os Relatórios: com duas,
 * o mesmo motivo apareceria como "Ganho" numa tela e "Venda" na outra, e quem
 * estivesse conferindo acharia que uma das duas está errada.
 */

export const RESULTADOS = [
  {
    valor: "ganho",
    rotulo: "Ganho",
    // O que a palavra quer dizer na prática, para quem está classificando 29
    // motivos de uma vez e precisa decidir rápido.
    ajuda: "O cliente fechou — é o desfecho que a campanha existe para produzir"
  },
  {
    valor: "perda",
    rotulo: "Perda",
    ajuda: "Era uma oportunidade e não se converteu"
  },
  {
    valor: "neutro",
    rotulo: "Não conta",
    ajuda:
      "Nunca foi oportunidade de venda (garantia, pós-venda, contato duplicado). Fica fora da conta"
  }
];

export const RESULTADO_PADRAO = "neutro";

const POR_VALOR = RESULTADOS.reduce((mapa, r) => {
  mapa[r.valor] = r;
  return mapa;
}, {});

export const rotuloDoResultado = (valor) =>
  POR_VALOR[valor]?.rotulo || POR_VALOR[RESULTADO_PADRAO].rotulo;

export const ajudaDoResultado = (valor) =>
  POR_VALOR[valor]?.ajuda || POR_VALOR[RESULTADO_PADRAO].ajuda;

/**
 * A cor do resultado nos gráficos e nas etiquetas.
 *
 * Verde e vermelho porque é a única leitura que dispensa legenda num gráfico de
 * desfecho — e o cinza do "não conta" diz sozinho que aquilo está fora da
 * conta. Os três tons foram escolhidos para funcionar nos DOIS modos: o verde e
 * o vermelho do MUI escurecem demais sobre o canvas escuro.
 */
export const CORES_DO_RESULTADO = {
  ganho: "#2E7D32",
  perda: "#C62828",
  neutro: "#8A8A93"
};

export const CORES_DO_RESULTADO_ESCURO = {
  ganho: "#66BB6A",
  perda: "#EF5350",
  neutro: "#8E8EA0"
};

export const corDoResultado = (valor, modoEscuro) =>
  (modoEscuro ? CORES_DO_RESULTADO_ESCURO : CORES_DO_RESULTADO)[valor] ||
  (modoEscuro ? CORES_DO_RESULTADO_ESCURO : CORES_DO_RESULTADO).neutro;

/**
 * "16,9%" — a taxa vem PRONTA do servidor e aqui só vira texto.
 *
 * Travessão e não "0%" quando ela é nula: "nenhum ganho em zero oportunidades
 * classificadas" e "nenhum ganho em 200" são coisas diferentes, e o zero
 * afirmaria um fracasso que não aconteceu. Mesma régua do `formatDuration`.
 */
export const formatarTaxa = (taxa) => {
  if (taxa === null || taxa === undefined) return "—";
  const n = Number(taxa);
  if (!Number.isFinite(n)) return "—";
  return `${n.toString().replace(".", ",")}%`;
};
