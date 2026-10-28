import React, { useEffect, useRef, useState } from "react";

import IconButton from "@material-ui/core/IconButton";
import InputBase from "@material-ui/core/InputBase";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import ArrowUpwardIcon from "@material-ui/icons/ArrowUpward";
import ArrowDownwardIcon from "@material-ui/icons/ArrowDownward";
import CloseIcon from "@material-ui/icons/Close";
import SearchIcon from "@material-ui/icons/Search";

import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  barra: {
    flex: "none",
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    padding: theme.spacing(0.5, 1.5),
    backgroundColor: theme.palette.superficie,
    borderBottom: `1px solid ${theme.palette.borda}`,
  },
  campo: {
    flex: 1,
    minWidth: 0,
    padding: theme.spacing(0.5, 1.5),
    borderRadius: 8,
    backgroundColor: theme.palette.superficie2,
  },
  contador: {
    whiteSpace: "nowrap",
    minWidth: 64,
    textAlign: "center",
    color: theme.palette.tintaSuave,
  },
  trecho: {
    flex: "none",
    padding: theme.spacing(0, 2, 0.75, 2),
    backgroundColor: theme.palette.superficie,
    borderBottom: `1px solid ${theme.palette.borda}`,
    color: theme.palette.tintaSuave,
    fontSize: 12,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
}));

const ATRASO_DA_DIGITACAO_MS = 400;
const TAMANHO_MINIMO = 2;

/**
 * A lupa do chat: procura um assunto na conversa e leva a pessoa até a
 * mensagem, como a busca do WhatsApp.
 *
 * A lista de mensagens carrega 20 por vez, então a busca é no SERVIDOR
 * (`GET /messages/:ticketId/search`) — procurar só no que já está na tela
 * deixaria de fora quase toda conversa longa. O servidor devolve os acertos
 * do mais novo para o mais antigo; a seta para cima vai para o mais antigo,
 * como no WhatsApp.
 *
 * Quem leva até a mensagem é a `MessagesList`: aqui só se escolhe qual.
 * `onIrPara` recebe o id e um número que muda a cada pedido — escolher a mesma
 * mensagem duas vezes precisa rolar de novo.
 */
const ConversationSearch = ({ ticketId, inicial, onIrPara, onFechar }) => {
  const classes = useStyles();
  const [texto, setTexto] = useState(inicial?.termo || "");
  const [resultados, setResultados] = useState([]);
  const [truncado, setTruncado] = useState(false);
  const [indice, setIndice] = useState(0);
  const [buscando, setBuscando] = useState(false);
  const [buscou, setBuscou] = useState(false);
  const pedido = useRef(0);
  // A mensagem que a busca da LISTA achou: a primeira ida é até ela, e não
  // até a mais nova — o card mostrou aquele trecho.
  const preferida = useRef(inicial?.messageId || null);

  // Troca de conversa: a busca anterior não vale mais. Vinda da busca da
  // lista, começa com o termo de lá.
  useEffect(() => {
    setTexto(inicial?.termo || "");
    preferida.current = inicial?.messageId || null;
    setResultados([]);
    setIndice(0);
    setBuscou(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId, inicial]);

  useEffect(() => {
    const termo = texto.trim();
    if (termo.length < TAMANHO_MINIMO) {
      setResultados([]);
      setIndice(0);
      setBuscou(false);
      return undefined;
    }

    const espera = setTimeout(async () => {
      const meu = ++pedido.current;
      setBuscando(true);
      try {
        const { data } = await api.get(`/messages/${ticketId}/search`, {
          params: { q: termo },
        });
        // Só a resposta do ÚLTIMO pedido vale: digitar rápido dispara várias, e
        // a mais lenta pode chegar depois e pintar o resultado de outro termo.
        if (meu !== pedido.current) return;
        const lista = data?.resultados || [];
        setResultados(lista);
        setTruncado(Boolean(data?.truncado));
        setBuscou(true);
        if (lista.length) {
          const i = Math.max(
            0,
            lista.findIndex((r) => r.id === preferida.current)
          );
          preferida.current = null;
          setIndice(i);
          onIrPara(lista[i].id);
        } else {
          setIndice(0);
        }
      } catch (err) {
        if (meu === pedido.current) toastError(err);
      } finally {
        if (meu === pedido.current) setBuscando(false);
      }
    }, ATRASO_DA_DIGITACAO_MS);

    return () => clearTimeout(espera);
    // `onIrPara` muda a cada render do pai e não deve refazer a busca.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto, ticketId]);

  const ir = (novo) => {
    if (!resultados.length) return;
    // Dá a volta: depois do último acerto, o primeiro.
    const i = (novo + resultados.length) % resultados.length;
    setIndice(i);
    onIrPara(resultados[i].id);
  };

  // Seta para cima = mais antigo (índice maior), como no WhatsApp.
  const maisAntigo = () => ir(indice + 1);
  const maisNovo = () => ir(indice - 1);

  const aoTeclar = (e) => {
    if (e.key === "Escape") {
      onFechar();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) maisNovo();
      else maisAntigo();
    }
  };

  const atual = resultados[indice];
  const rotulo = buscando
    ? "Buscando…"
    : !buscou
    ? ""
    : resultados.length === 0
    ? "Nada achado"
    : `${indice + 1} de ${resultados.length}${truncado ? "+" : ""}`;

  return (
    <>
      <div className={classes.barra} role="search">
        <SearchIcon fontSize="small" color="disabled" />
        <InputBase
          autoFocus
          className={classes.campo}
          placeholder="Buscar na conversa"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={aoTeclar}
          inputProps={{ "aria-label": "Buscar na conversa" }}
        />
        <Typography variant="caption" className={classes.contador} aria-live="polite">
          {rotulo}
        </Typography>
        <Tooltip title="Mais antiga">
          <span>
            <IconButton
              size="small"
              onClick={maisAntigo}
              disabled={resultados.length < 2}
              aria-label="Resultado mais antigo"
            >
              <ArrowUpwardIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Mais nova">
          <span>
            <IconButton
              size="small"
              onClick={maisNovo}
              disabled={resultados.length < 2}
              aria-label="Resultado mais novo"
            >
              <ArrowDownwardIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Fechar a busca">
          <IconButton size="small" onClick={onFechar} aria-label="Fechar a busca">
            <CloseIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </div>
      {atual?.trecho && (
        <div className={classes.trecho} title={atual.trecho}>
          {atual.fromMe ? "Você: " : ""}
          {atual.trecho}
        </div>
      )}
    </>
  );
};

export default ConversationSearch;
