import { useState, useEffect } from "react";
import toastError from "../../errors/toastError";

import api from "../../services/api";

const useTickets = ({
  searchParam,
  tags,
  anyTags,
  excludeTags,
  users,
  whatsapps,
  pageNumber,
  status,
  date,
  updatedAt,
  showAll,
  queueIds,
  withUnreadMessages,
  isGroup,
  comOs,
  janela,
  // Muda quando a lista precisa ser buscada de novo sem que nenhum filtro
  // tenha mudado — hoje, quando o socket volta de uma queda.
  recarga,
}) => {
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [tickets, setTickets] = useState([]);
  /*
   * O TOTAL que o servidor encontrou, não o tamanho da página. Ele já vinha na
   * resposta (o `count` do `findAndCountAll`) e era descartado aqui — era por
   * isso que o badge da aba mostrava o que a tela tinha montado em vez de
   * quantos atendimentos existem. Ver o comentário em `TicketsListCustom`.
   */
  const [count, setCount] = useState(0);

  useEffect(() => {
    setLoading(true);
    // A resposta de um filtro que já foi trocado não pode pintar a lista do
    // filtro atual: sem isto, a que chegasse por último vencia.
    let ativo = true;
    const delayDebounceFn = setTimeout(() => {
      const fetchTickets = async () => {
        try {
          const { data } = await api.get("/tickets", {
            params: {
              searchParam,
              pageNumber,
              tags,
              anyTags,
              excludeTags,
              users,
              whatsapps,
              status,
              date,
              updatedAt,
              showAll,
              queueIds,
              withUnreadMessages,
              isGroup,
              comOs,
              janela,
            },
          });
          if (!ativo) return;
          setTickets(data.tickets);
          setCount(data.count || 0);
          setHasMore(data.hasMore);
          setLoading(false);
        } catch (err) {
          if (!ativo) return;
          setLoading(false);
          toastError(err);
        }
      };
      fetchTickets();
    }, 500);
    return () => {
      ativo = false;
      clearTimeout(delayDebounceFn);
    };
  }, [
    searchParam,
    tags,
    anyTags,
    excludeTags,
    users,
    whatsapps,
    pageNumber,
    status,
    date,
    updatedAt,
    showAll,
    queueIds,
    withUnreadMessages,
    isGroup,
    comOs,
    janela,
    recarga,
  ]);

  return { tickets, count, loading, hasMore };
};

export default useTickets;
