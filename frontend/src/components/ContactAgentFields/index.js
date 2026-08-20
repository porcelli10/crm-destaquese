import React, { useCallback, useEffect, useRef, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import Box from "@material-ui/core/Box";
import Button from "@material-ui/core/Button";
import CircularProgress from "@material-ui/core/CircularProgress";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import LockOutlinedIcon from "@material-ui/icons/LockOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { SocketContext } from "../../context/Socket/SocketContext";

const useStyles = makeStyles(theme => ({
  aviso: {
    marginTop: 8,
    padding: "6px 8px",
    borderRadius: 4,
    fontSize: 12,
    // Fundo claro fixo pede tinta fixa junto: bloco pastel com a cor do tema
    // fica quase branco no modo escuro (armadilha já documentada no CLAUDE.md).
    background: "#FFF3E0",
    color: "#1A1A1A"
  },
  rodape: {
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 10
  },
  legenda: {
    fontSize: 11,
    lineHeight: 1.4,
    color: theme.palette.tintaFraca || theme.palette.text.secondary
  },
  cadeado: {
    fontSize: 13,
    marginLeft: 4,
    verticalAlign: "middle",
    color: theme.palette.primary.main
  }
}));

/**
 * A FICHA do cliente — a segunda memória, dividida com o agente de IA.
 *
 * Campo com cadeado foi fixado por uma pessoa: o agente lê e nunca reescreve.
 * Campo sem cadeado o agente ainda pode preencher sozinho.
 */
const ContactAgentFields = ({ contactId }) => {
  const classes = useStyles();
  const socketManager = React.useContext(SocketContext);

  const [campos, setCampos] = useState([]);
  const [rascunho, setRascunho] = useState({});
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState("");

  // Quais campos a PESSOA mexeu. É por esta marca que se decide o que salvar —
  // ver o comentário em `salvar`. Em `ref` porque nada na tela depende dela
  // para ser redesenhado, e em estado ela provocaria um render por tecla.
  const tocados = useRef(new Set());

  const aplicar = useCallback(lista => {
    setCampos(lista);
    const inicial = {};
    lista.forEach(c => {
      inicial[c.name] = c.value || "";
    });
    setRascunho(inicial);
    tocados.current = new Set();
  }, []);

  useEffect(() => {
    if (!contactId) return;
    let ativo = true;
    setCarregando(true);
    tocados.current = new Set();
    (async () => {
      try {
        const { data } = await api.get(`/contacts/${contactId}/agent-fields`);
        if (ativo) aplicar(data.campos || []);
      } catch (err) {
        if (ativo) toastError(err);
      } finally {
        if (ativo) setCarregando(false);
      }
    })();
    return () => {
      ativo = false;
    };
  }, [contactId, aplicar]);

  useEffect(() => {
    if (!contactId) return;
    // Mesma fonte que o resto da tela usa (ConversationWindow, KanbanChatDrawer).
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);

    const aoAtualizar = data => {
      if (data.action !== "update" || data.contactId !== contactId) return;
      const novos = data.campos || [];
      setCampos(novos);
      // A gaveta fica aberta durante a conversa, e o agente vai preenchendo a
      // ficha enquanto o cliente fala — o campo tem de aparecer sem F5. Mas o
      // que a pessoa está digitando NÃO é sobrescrito: trocar o texto por baixo
      // da mão de quem escreve é pior do que mostrar um valor velho.
      setRascunho(atual => {
        const novo = { ...atual };
        novos.forEach(c => {
          if (!tocados.current.has(c.name)) novo[c.name] = c.value || "";
        });
        return novo;
      });
    };

    socket.on(`company-${companyId}-contactAgentFields`, aoAtualizar);
    return () => {
      socket.off(`company-${companyId}-contactAgentFields`, aoAtualizar);
    };
  }, [contactId, socketManager]);

  const salvar = async () => {
    // Só vai o que a PESSOA mexeu. Mandar a ficha inteira fixaria de uma vez
    // tudo o que o agente havia preenchido — quem corrigiu o endereço
    // congelaria o interesse, o aparelho e o resto sem saber, e o agente
    // pararia de atualizar a ficha para sempre.
    const alterados = campos
      .filter(c => tocados.current.has(c.name))
      .map(c => ({ name: c.name, value: rascunho[c.name] ?? "" }));
    if (!alterados.length) return;

    setSalvando(true);
    setAviso("");
    try {
      const { data } = await api.put(`/contacts/${contactId}/agent-fields`, {
        campos: alterados
      });
      aplicar(data.campos || []);
      // O motivo vai para a TELA, não só para o log: ficha que travou aqui e
      // não chegou ao agente faz a pessoa acreditar que ele já sabe o
      // endereço, e ele continua perguntando.
      if (data.envio && !data.envio.enviado) setAviso(data.envio.motivo || "");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  if (carregando) {
    return (
      <Box display="flex" justifyContent="center" py={1}>
        <CircularProgress size={20} />
      </Box>
    );
  }

  // Sem campos cadastrados a empresa não usa ficha — um bloco vazio com um
  // título só ocuparia espaço na gaveta sem dizer nada.
  if (!campos.length) return null;

  const alterado = campos.some(
    c => tocados.current.has(c.name) && (rascunho[c.name] || "") !== (c.value || "")
  );

  return (
    <Box>
      {campos.map(campo => (
        <TextField
          key={campo.name}
          label={
            <span>
              {campo.name}
              {campo.pinned && (
                <Tooltip
                  title={
                    campo.pinnedByName
                      ? `Fixado por ${campo.pinnedByName} — o agente de IA não altera`
                      : "Fixado pela equipe — o agente de IA não altera"
                  }
                >
                  <LockOutlinedIcon className={classes.cadeado} />
                </Tooltip>
              )}
            </span>
          }
          value={rascunho[campo.name] || ""}
          onChange={e => {
            tocados.current.add(campo.name);
            setRascunho(atual => ({ ...atual, [campo.name]: e.target.value }));
          }}
          variant="outlined"
          size="small"
          fullWidth
          multiline
          margin="dense"
        />
      ))}

      {!!aviso && <div className={classes.aviso}>{aviso}</div>}

      <div className={classes.rodape}>
        <span className={classes.legenda}>
          O que você salvar aqui fica fixado e o agente de IA não altera mais.
          Apagar um campo devolve ele ao agente.
        </span>
        <Button
          variant="contained"
          color="primary"
          size="small"
          disabled={!alterado || salvando}
          onClick={salvar}
        >
          {salvando ? "Salvando..." : "Salvar"}
        </Button>
      </div>
    </Box>
  );
};

export default ContactAgentFields;
