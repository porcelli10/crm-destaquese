import { useContext, useEffect, useRef, useState } from "react";

import { SocketContext } from "../../context/Socket/SocketContext";

/**
 * O instante em que a janela de 24h foi reiniciada — ou seja, a última mensagem
 * do CLIENTE nesta conversa, acompanhada em tempo real.
 *
 * A semente vem do backend (`ticket.lastInboundAt`); o socket a reinicia quando
 * o cliente responde. Sem essa segunda parte o indicador congela: a prop do
 * ticket só muda quando o componente refaz o fetch, então o cliente escreveria,
 * a janela reabriria por 24h, e a tela continuaria mostrando "fora da janela"
 * até alguém recarregar — afirmando um bloqueio que já não existe.
 *
 * Mora num hook porque DOIS lugares precisam do mesmo valor: o selo de contagem
 * dentro da conversa (`ConversationWindow`) e a bolinha do card da lista
 * (`JanelaDaConversaDot`). Com duas implementações, uma se atualizaria e a
 * outra não — e as duas ficam na mesma tela, lado a lado.
 */
const useBaseDaJanela = (ticket, { acompanharSocket = true } = {}) => {
  const socketManager = useContext(SocketContext);
  const [baseAt, setBaseAt] = useState(ticket?.lastInboundAt || null);
  const ticketIdRef = useRef(ticket?.id);

  // Trocar de conversa reinicia a base com a do ticket novo. Sem isto, a
  // conversa seguinte herdaria a janela da anterior.
  useEffect(() => {
    ticketIdRef.current = ticket?.id;
    setBaseAt(ticket?.lastInboundAt || null);
  }, [ticket?.id, ticket?.lastInboundAt]);

  useEffect(() => {
    /*
     * Quem monta MUITAS instâncias de uma vez passa `acompanharSocket: false`.
     *
     * É o caso da lista de atendimentos: são até 40 cards, e 40 assinaturas do
     * mesmo evento fariam cada mensagem recebida acordar os 40 para que um
     * respondesse. Lá o `lastInboundAt` já chega derivado pelo reducer da
     * lista, que escuta o socket UMA vez e reparte — o card só precisa ler a
     * prop. Numa conversa aberta, que é uma só, o hook assina normalmente.
     *
     * O hook continua sendo chamado nos dois casos: quem decide é a opção,
     * nunca um `if` em volta da chamada — isso quebraria a ordem dos hooks.
     */
    if (!acompanharSocket) return undefined;

    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);

    const handler = (data) => {
      if (
        data.action === "create" &&
        data.message?.ticketId === ticketIdRef.current &&
        data.message?.fromMe === false
      ) {
        setBaseAt(data.message.createdAt);
      }
    };

    const eventName = `company-${companyId}-appMessage`;
    socket.on(eventName, handler);
    // Remove só o NOSSO handler — o socket é compartilhado, e desconectá-lo
    // aqui derrubaria o tempo real do resto da tela.
    return () => socket.off(eventName, handler);
  }, [socketManager, acompanharSocket]);

  return baseAt;
};

export default useBaseDaJanela;
