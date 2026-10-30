import { useState, useEffect } from "react";
import toastError from "../../errors/toastError";

import api from "../../services/api";

/*
 * A última PRIMEIRA PÁGINA de cada conjunto de filtros, fora do componente.
 *
 * Voltar para Atendimentos remonta as listas e elas nasciam vazias, com o
 * esqueleto, até a resposta chegar — ~150 ms de servidor mais a viagem até a
 * VPS. Com isto a lista aparece na hora com o que se viu da última vez e é
 * trocada pela versão nova assim que ela chega (`fresca: true`, que a lista
 * usa para SUBSTITUIR, e não mesclar: um atendimento que saiu da aba enquanto
 * a tela estava fechada não pode continuar aparecendo).
 *
 * A chave inclui empresa e usuário: quem não é admin vê um recorte próprio, e
 * o mesmo navegador pode trocar de login. Só a página 1 e só sem busca — a
 * busca é digitada e cada termo seria uma entrada que ninguém revisita.
 * Teto de 30 entradas; é memória do processo, some no F5.
 */
const ultimaPagina = new Map();
const TETO_DO_CACHE = 30;

const guardar = (chave, valor) => {
  if (ultimaPagina.has(chave)) ultimaPagina.delete(chave);
  ultimaPagina.set(chave, valor);
  if (ultimaPagina.size > TETO_DO_CACHE) {
    ultimaPagina.delete(ultimaPagina.keys().next().value);
  }
};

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
   * `true` quando `tickets` veio do servidor agora, `false` quando é a cópia
   * guardada. A lista substitui a página 1 só com a resposta fresca.
   */
  const [fresca, setFresca] = useState(false);
  /*
   * O TOTAL que o servidor encontrou, não o tamanho da página. Ele já vinha na
   * resposta (o `count` do `findAndCountAll`) e era descartado aqui — era por
   * isso que o badge da aba mostrava o que a tela tinha montado em vez de
   * quantos atendimentos existem. Ver o comentário em `TicketsListCustom`.
   */
  const [count, setCount] = useState(0);

  useEffect(() => {
    const params = {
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
    };

    const guardavel = Number(pageNumber) === 1 && !searchParam;
    const chave = guardavel
      ? JSON.stringify({
          c: localStorage.getItem("companyId"),
          u: localStorage.getItem("userId"),
          ...params,
        })
      : null;

    const guardada = chave ? ultimaPagina.get(chave) : null;
    if (guardada) {
      setFresca(false);
      setTickets(guardada.tickets);
      setCount(guardada.count);
      setHasMore(guardada.hasMore);
      setLoading(false);
    } else {
      setLoading(true);
    }

    // A resposta de um filtro que já foi trocado não pode pintar a lista do
    // filtro atual: sem isto, a que chegasse por último vencia.
    let ativo = true;

    /*
     * Sem espera. Havia aqui um debounce de 500 ms em TODA carga da lista
     * (abrir a tela, trocar de aba, filtro, reconexão), em cima dos 500 ms que
     * o campo de busca já espera por conta própria em `TicketsManagerTabs`.
     * Os filtros chegam como texto (`JSON.stringify` em quem chama), então
     * não há re-render produzindo pedidos em rajada para ele absorver.
     */
    const fetchTickets = async () => {
      try {
        const { data } = await api.get("/tickets", { params });
        if (!ativo) return;
        if (chave) {
          guardar(chave, {
            tickets: data.tickets,
            count: data.count || 0,
            hasMore: data.hasMore,
          });
        }
        // `fresca` ANTES de `tickets`: no React 17 cada setState depois de um
        // `await` vira um render próprio, e a lista decide REPLACE × LOAD no
        // render em que `tickets` muda. Com `fresca` por último, a resposta
        // nova entrava como LOAD (mescla) sobre a página guardada, e o que foi
        // finalizado ou transferido enquanto isso continuava na tela até o F5.
        setFresca(true);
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

    return () => {
      ativo = false;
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

  return { tickets, count, loading, hasMore, fresca };
};

export default useTickets;
