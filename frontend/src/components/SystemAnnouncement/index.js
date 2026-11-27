import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useHistory } from "react-router-dom";
import api from "../../services/api";
import { SocketContext } from "../../context/Socket/SocketContext";
import JanelaDoComunicado from "./JanelaDoComunicado";

/*
 * A janela de novidades na abertura do painel (2026-11-27).
 *
 * Mostra os comunicados APROVADOS pela Empresa 1 que este usuário ainda não
 * viu, um de cada vez. "Entendi" marca como visto e não volta mais; "Lembrar
 * depois" fecha só nesta sessão do navegador (volta no próximo login). O
 * botão do comunicado marca como visto e clicado, e abre o link.
 *
 * Quando a Empresa 1 aprova um comunicado com o painel aberto, o socket avisa
 * e a janela aparece na hora.
 */

const CHAVE_ADIADOS = "comunicadosAdiados";

const lerAdiados = () => {
  try {
    return JSON.parse(sessionStorage.getItem(CHAVE_ADIADOS) || "[]");
  } catch {
    return [];
  }
};

const adiar = (id) => {
  try {
    const lista = lerAdiados();
    if (!lista.includes(id)) lista.push(id);
    sessionStorage.setItem(CHAVE_ADIADOS, JSON.stringify(lista));
  } catch {
    /* sem sessionStorage: volta no próximo carregamento */
  }
};

const ComunicadosDoSistema = () => {
  const history = useHistory();
  const socketManager = useContext(SocketContext);
  const [fila, setFila] = useState([]);
  const [total, setTotal] = useState(0);
  const carregando = useRef(false);

  const carregar = useCallback(async () => {
    if (carregando.current) return;
    carregando.current = true;
    try {
      const { data } = await api.get("/announcements/pending");
      const adiados = lerAdiados();
      const novos = (Array.isArray(data) ? data : []).filter(
        (c) => !adiados.includes(c.id)
      );
      setFila(novos);
      setTotal(novos.length);
    } catch {
      /* a janela é cortesia: falhar não pode atrapalhar o painel */
    } finally {
      carregando.current = false;
    }
  }, []);

  useEffect(() => {
    // Um respiro para o painel montar antes de cobrir a tela.
    const t = setTimeout(carregar, 1200);
    return () => clearTimeout(t);
  }, [carregar]);

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);
    if (!socket) return undefined;
    const aoMudar = (data) => {
      if (data?.action === "published") carregar();
    };
    socket.on("system-announcement", aoMudar);
    return () => socket.off("system-announcement", aoMudar);
  }, [socketManager, carregar]);

  const atual = fila[0];

  const avancar = () => setFila((f) => f.slice(1));

  const marcarVisto = (clickedCta = false) =>
    api
      .post(`/announcements/${atual.id}/seen`, { clickedCta })
      .catch(() => undefined);

  const entendi = () => {
    marcarVisto(false);
    avancar();
  };

  const depois = () => {
    adiar(atual.id);
    avancar();
  };

  const botao = () => {
    const url = atual.ctaUrl;
    marcarVisto(true);
    avancar();
    if (!url) return;
    if (url.startsWith("/")) history.push(url);
    else window.open(url, "_blank", "noopener,noreferrer");
  };

  if (!atual) return null;

  return (
    <JanelaDoComunicado
      comunicado={atual}
      open
      onFechar={depois}
      onEntendi={entendi}
      onBotao={botao}
      posicao={total - fila.length + 1}
      total={total}
      textoFechar="Lembrar depois"
    />
  );
};

export default ComunicadosDoSistema;
