import React, { useState, useEffect, createContext } from "react";
import { useHistory } from "react-router-dom";

const TicketsContext = createContext();

const TicketsContextProvider = ({ children }) => {
	const [currentTicket, setCurrentTicket] = useState({ id: null, code: null });
    const history = useHistory();

    /*
     * A guarda é o UUID, e não o id.
     *
     * Este é o único lugar do sistema que monta a URL do atendimento a partir
     * do contexto — e ele conferia `id` para depois usar `uuid`. Quem chamasse
     * `setCurrentTicket` com um objeto que tem id e não tem uuid navegava para
     * **`/tickets/undefined`**, literalmente: o `Ticket` então pedia
     * `GET /tickets/u/undefined`, e o Postgres derrubava a requisição com
     * `invalid input syntax for type uuid`.
     *
     * Não era hipótese: `pages/TicketsAdvanced` (a tela de celular, que entra
     * abaixo de `md`) fazia exatamente isso no efeito de montagem. Medido em
     * 2026-08-25, **21 ocorrências em 20 minutos** no log de produção.
     *
     * Conferir o uuid resolve para qualquer chamador, presente ou futuro —
     * corrigir só o `TicketsAdvanced` deixaria a armadilha armada para o
     * próximo.
     */
    useEffect(() => {
        if (currentTicket.uuid) {
            history.push(`/tickets/${currentTicket.uuid}`);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentTicket])

	return (
		<TicketsContext.Provider
			value={{ currentTicket, setCurrentTicket }}
		>
			{children}
		</TicketsContext.Provider>
	);
};

export { TicketsContext, TicketsContextProvider };
