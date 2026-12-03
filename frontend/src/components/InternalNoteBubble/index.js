import React, { useContext } from "react";
import { makeStyles } from "@material-ui/core/styles";
import { IconButton, Tooltip } from "@material-ui/core";
import LockOutlinedIcon from "@material-ui/icons/LockOutlined";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import { format, parseISO } from "date-fns";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";

/*
 * A nota interna no meio da conversa (2026-12-04). Amarela e com cadeado,
 * centralizada: não é do cliente nem foi para ele. Mora em `TicketNotes` —
 * nunca em `Messages` —, e por isso não passa por envio nenhum.
 *
 * O fundo é sempre claro, então a tinta é fixa escura também (a regra do
 * modo escuro para bloco pastel).
 */
const useStyles = makeStyles(() => ({
  linha: {
    display: "flex",
    justifyContent: "center",
    margin: "8px 0",
  },
  balao: {
    maxWidth: "80%",
    minWidth: 220,
    backgroundColor: "#FFF4CC",
    border: "1px solid #E0B100",
    borderRadius: 10,
    padding: "6px 10px 8px",
    color: "#1A1A1A",
    boxShadow: "0 1px 1px rgba(0,0,0,0.06)",
  },
  topo: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    fontSize: 11,
    fontWeight: 600,
    color: "#7A5A00",
  },
  icone: { fontSize: 14 },
  texto: {
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    fontSize: 14,
    marginTop: 2,
  },
  apagar: { padding: 2, marginLeft: "auto", color: "#7A5A00" },
}));

const InternalNoteBubble = ({ nota }) => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const podeApagar =
    user?.profile === "admin" || Number(nota.userId) === Number(user?.id);

  const apagar = async () => {
    if (!window.confirm("Apagar esta nota interna?")) return;
    try {
      // A conversa tira o balão pelo socket (`ticketNote` delete).
      await api.delete(`/ticket-notes/${nota.id}`);
    } catch (err) {
      toastError(err);
    }
  };

  let hora = "";
  try {
    hora = format(parseISO(nota.createdAt), "dd/MM HH:mm");
  } catch (e) {
    hora = "";
  }

  return (
    <div className={classes.linha}>
      <div className={classes.balao} role="note" aria-label="Nota interna">
        <div className={classes.topo}>
          <LockOutlinedIcon className={classes.icone} />
          <span>
            Nota interna · {nota.user?.name || "Equipe"}
            {hora ? ` · ${hora}` : ""}
          </span>
          {podeApagar && (
            <Tooltip title="Apagar nota">
              <IconButton className={classes.apagar} aria-label="Apagar nota" onClick={apagar}>
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        </div>
        <div className={classes.texto}>{nota.note}</div>
      </div>
    </div>
  );
};

export default InternalNoteBubble;
