import React, { createContext, useEffect, useState } from "react";

/**
 * UM relógio para o painel inteiro.
 *
 * As contagens regressivas da janela de 24h precisam andar de segundo em
 * segundo. Um `setInterval` dentro de cada card seriam centenas de
 * temporizadores numa tela só; e guardar o instante no estado da PÁGINA faria
 * o quadro inteiro — colunas, cards, etiquetas — re-renderizar a cada segundo.
 *
 * Com o instante num contexto próprio, só quem o consome volta a renderizar:
 * na prática, o `<span>` da contagem dentro de cada card.
 */
export const TiqueDoPainelContext = createContext(Date.now());

export const TiqueDoPainelProvider = ({ children }) => {
  const [agora, setAgora] = useState(() => Date.now());

  useEffect(() => {
    const relogio = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(relogio);
  }, []);

  return (
    <TiqueDoPainelContext.Provider value={agora}>
      {children}
    </TiqueDoPainelContext.Provider>
  );
};
