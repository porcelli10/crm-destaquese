import React from "react";

/**
 * A roda, em SVG puro.
 *
 * SVG e não canvas nem imagem: as fatias são texto de verdade (dá para ler com
 * leitor de tela e para selecionar), a roda escala sem borrar em qualquer
 * tamanho de celular, e não custa dependência nenhuma no bundle.
 *
 * QUEM DECIDE O PRÊMIO É O SERVIDOR. Esta roda só sabe PARAR onde mandaram —
 * ela recebe o índice pronto. A tentação é deixar a página sortear, porque a
 * animação fica mais simples de escrever; mas o código de uma página pública
 * está à vista de qualquer visitante, e quem abrisse o DevTools escolheria o
 * próprio prêmio.
 */

const RAIO = 140;
const CENTRO = 150;

/** Ponto na borda da roda, para o ângulo dado. */
const ponto = (graus, raio = RAIO) => {
  // -90 põe o zero grau às 12 horas, que é onde o ponteiro está. Sem isso a
  // primeira fatia começaria às 3 horas e a roda pararia um quarto de volta
  // fora do lugar.
  const rad = ((graus - 90) * Math.PI) / 180;
  return [CENTRO + raio * Math.cos(rad), CENTRO + raio * Math.sin(rad)];
};

const fatiaPath = (inicio, fim) => {
  const [x1, y1] = ponto(inicio);
  const [x2, y2] = ponto(fim);
  // `largeArc` só importa quando a roda tem uma ou duas fatias — aí o arco
  // passa de meia volta e sem a bandeira o SVG desenha o pedaço errado.
  const largeArc = fim - inicio > 180 ? 1 : 0;
  return `M ${CENTRO} ${CENTRO} L ${x1} ${y1} A ${RAIO} ${RAIO} 0 ${largeArc} 1 ${x2} ${y2} Z`;
};

/**
 * O texto cabe? Rótulo comprido em fatia estreita vira borrão.
 *
 * Cortar com reticências é melhor do que deixar transbordar por cima da fatia
 * vizinha — e o nome completo do prêmio aparece por extenso no resultado, que
 * é onde ele importa de verdade.
 */
const encurtar = (texto, limite) =>
  texto.length > limite ? `${texto.slice(0, limite - 1)}…` : texto;

const Roda = ({ prizes, rotacao, girando, cor }) => {
  const fatias = prizes.length;
  const passo = 360 / fatias;

  // Quanto mais fatias, menos espaço para escrever.
  const limiteDeTexto = fatias <= 4 ? 18 : fatias <= 6 ? 14 : 11;
  const tamanhoDaFonte = fatias <= 6 ? 12 : 10;

  return (
    <div style={{ position: "relative", width: "100%", maxWidth: 320 }}>
      {/*
        O ponteiro fica FORA do grupo que gira — ele é o que está parado
        enquanto a roda passa por baixo. Dentro, giraria junto e a roda nunca
        pareceria parar em lugar nenhum.
      */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          top: -2,
          left: "50%",
          transform: "translateX(-50%)",
          width: 0,
          height: 0,
          borderLeft: "12px solid transparent",
          borderRight: "12px solid transparent",
          borderTop: `20px solid ${cor}`,
          filter: "drop-shadow(0 2px 2px rgba(0,0,0,0.25))",
          zIndex: 2,
        }}
      />

      <svg viewBox="0 0 300 300" style={{ width: "100%", display: "block" }}>
        <g
          style={{
            transform: `rotate(${rotacao}deg)`,
            transformOrigin: "150px 150px",
            /*
             * `cubic-bezier` com desaceleração longa: a roda dispara e vai
             * morrendo. Um `ease-out` comum para rápido demais e a parada não
             * cria suspense nenhum — que é a única coisa que uma roleta
             * precisa entregar.
             */
            transition: girando
              ? "transform 5s cubic-bezier(0.17, 0.67, 0.12, 0.99)"
              : "none",
          }}
        >
          {prizes.map((premio, i) => {
            const inicio = i * passo;
            const fim = inicio + passo;
            const [tx, ty] = ponto(inicio + passo / 2, RAIO * 0.62);

            return (
              <g key={premio.id}>
                <path
                  d={fatiaPath(inicio, fim)}
                  fill={premio.color}
                  stroke="#FFFFFF"
                  strokeWidth="2"
                  /*
                   * Fatia esgotada continua desenhada, apagada. Sumir com ela
                   * faria a roda mudar de forma entre um cliente e o outro, na
                   * frente da fila — que lê como defeito, não como "o brinde
                   * acabou".
                   */
                  opacity={premio.esgotado ? 0.35 : 1}
                />
                <text
                  x={tx}
                  y={ty}
                  fill="#FFFFFF"
                  fontSize={tamanhoDaFonte}
                  fontWeight="700"
                  textAnchor="middle"
                  dominantBaseline="middle"
                  transform={`rotate(${inicio + passo / 2} ${tx} ${ty})`}
                  style={{ pointerEvents: "none", userSelect: "none" }}
                >
                  {encurtar(premio.label, limiteDeTexto)}
                </text>
              </g>
            );
          })}
        </g>

        {/* O miolo, que esconde o encontro dos vértices das fatias. */}
        <circle cx="150" cy="150" r="26" fill="#FFFFFF" />
        <circle cx="150" cy="150" r="26" fill="none" stroke={cor} strokeWidth="3" />
      </svg>
    </div>
  );
};

export default Roda;
