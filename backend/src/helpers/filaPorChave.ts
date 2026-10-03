/**
 * Executa tarefas da MESMA chave uma de cada vez, na ordem em que chegaram.
 * Chaves diferentes seguem em paralelo.
 *
 * Existe para os webhooks de mensagem: cada mensagem chega num POST próprio e
 * era processada em paralelo. Um lead NOVO que manda duas mensagens seguidas
 * disparava duas criações de contato e de atendimento ao mesmo tempo; a segunda
 * batia na constraint única, o erro só ia para o log e **a mensagem se perdia**
 * — sem gravar e sem chegar ao agente de IA —, com o 200 já devolvido à Meta.
 * Com a chave sendo o contato, a segunda espera a primeira terminar e encontra
 * o contato e o atendimento já criados. De carona, as mensagens de um mesmo
 * contato passam a ser gravadas na ordem em que chegaram.
 *
 * É em MEMÓRIA, por processo: serve porque o backend roda numa réplica só.
 * Com mais de uma, a trava teria de ir para o Redis.
 *
 * A espera pela tarefa anterior tem teto: uma tarefa presa (download de mídia
 * que não volta) não pode segurar para sempre as mensagens seguintes do
 * contato.
 */
const filas = new Map<string, Promise<void>>();

const ESPERA_MAXIMA_MS = 30000;

const comTeto = (anterior: Promise<void>): Promise<void> =>
  new Promise(resolve => {
    const relogio = setTimeout(resolve, ESPERA_MAXIMA_MS);
    anterior.then(() => {
      clearTimeout(relogio);
      resolve();
    });
  });

const emFilaPorChave = <T>(
  chave: string,
  tarefa: () => Promise<T>
): Promise<T> => {
  const anterior = filas.get(chave) || Promise.resolve();

  const execucao = comTeto(anterior).then(tarefa);

  // O que fica na fila nunca rejeita: a falha de uma tarefa é de quem a
  // chamou, e não pode impedir a seguinte de rodar.
  const fim: Promise<void> = execucao.then(
    () => undefined,
    () => undefined
  );
  filas.set(chave, fim);
  fim.then(() => {
    if (filas.get(chave) === fim) filas.delete(chave);
  });

  return execucao;
};

/** Só para os testes e para diagnóstico: quantas chaves têm tarefa pendente. */
export const filasPendentes = (): number => filas.size;

export default emFilaPorChave;
