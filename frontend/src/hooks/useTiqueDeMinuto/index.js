import { useEffect, useState } from "react";

const INTERVALO_MS = 60 * 1000;

/*
 * Um relógio de minuto para a tela inteira, não um por componente.
 *
 * A lista de atendimentos monta até 40 cards por página, e cada um mostra o
 * estado da janela de 24h — que muda com o tempo mesmo sem mensagem nenhuma.
 * Um `setInterval` por card seriam 40 temporizadores disparando em 40 instantes
 * diferentes, com 40 repinturas espalhadas ao longo do minuto. É a mesma
 * decisão já tomada no Painel Ao Vivo (`TiqueDoPainelProvider`), que lá é de
 * segundo porque tem contagem regressiva à vista.
 *
 * Módulo, e não contexto: é relógio, não estado da aplicação — ninguém precisa
 * montar provider para usá-lo, e um componente solto (o cabeçalho da conversa)
 * lê o mesmo valor que os cards da lista.
 *
 * O temporizador só existe enquanto houver quem escute: o primeiro inscrito o
 * liga e o último a sair o desliga. Sem isso, sair da tela de atendimentos
 * deixaria um `setInterval` rodando para sempre.
 */
const ouvintes = new Set();
let temporizador = null;

const inscrever = aviso => {
  ouvintes.add(aviso);

  if (!temporizador) {
    temporizador = setInterval(() => {
      // O MESMO instante para todos: dois `Date.now()` no mesmo tique dariam
      // valores diferentes, e o React repintaria em duas levas.
      const agora = Date.now();
      ouvintes.forEach(fn => fn(agora));
    }, INTERVALO_MS);
  }

  return () => {
    ouvintes.delete(aviso);
    if (ouvintes.size === 0 && temporizador) {
      clearInterval(temporizador);
      temporizador = null;
    }
  };
};

/** O instante atual, atualizado de minuto em minuto. */
const useTiqueDeMinuto = () => {
  const [agora, setAgora] = useState(() => Date.now());

  useEffect(() => inscrever(setAgora), []);

  return agora;
};

export default useTiqueDeMinuto;
