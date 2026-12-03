import { useCallback, useContext, useEffect, useState } from "react";

import api from "../../services/api";
import { AuthContext } from "../../context/Auth/AuthContext";
import { SocketContext } from "../../context/Socket/SocketContext";

/*
 * Participantes do atendimento (2026-12-04). Lê GET /tickets/:id/participants
 * e se atualiza pelo socket `ticketParticipant` (o servidor avisa a sala da
 * conversa e a sala de quem entrou ou saiu).
 *
 *   const { ativo, participantes, souParticipante, recarregar } =
 *     useParticipantes(ticketId);
 *
 * `ativo` = a empresa ligou "Participantes no atendimento". Os participantes
 * que já existem continuam valendo com a opção desligada (só não se adiciona).
 */
const useParticipantes = (ticketId) => {
  const { user } = useContext(AuthContext);
  const socketManager = useContext(SocketContext);
  const [estado, setEstado] = useState({ ativo: false, participantes: [] });

  const recarregar = useCallback(async () => {
    if (!ticketId) return;
    try {
      const { data } = await api.get(`/tickets/${ticketId}/participants`);
      setEstado({
        ativo: !!data?.ativo,
        participantes: Array.isArray(data?.participantes) ? data.participantes : [],
      });
    } catch (err) {
      // Sem participantes visíveis é o comportamento de antes disto existir.
      setEstado({ ativo: false, participantes: [] });
    }
  }, [ticketId]);

  useEffect(() => {
    setEstado({ ativo: false, participantes: [] });
    recarregar();
  }, [recarregar]);

  useEffect(() => {
    if (!ticketId) return undefined;
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);
    socket.on(`company-${companyId}-ticketParticipant`, (data) => {
      if (Number(data?.ticketId) === Number(ticketId)) recarregar();
    });
    return () => socket.disconnect();
  }, [ticketId, socketManager, recarregar]);

  const souParticipante = estado.participantes.some(
    (p) => Number(p.userId) === Number(user?.id)
  );

  return { ...estado, souParticipante, recarregar };
};

export default useParticipantes;
