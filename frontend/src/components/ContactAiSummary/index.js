import React, { useCallback, useContext, useEffect, useState } from "react";
import { makeStyles } from "@material-ui/core/styles";
import Typography from "@material-ui/core/Typography";
import Button from "@material-ui/core/Button";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import TextField from "@material-ui/core/TextField";
import CircularProgress from "@material-ui/core/CircularProgress";
import Collapse from "@material-ui/core/Collapse";
import AutorenewOutlinedIcon from "@material-ui/icons/AutorenewOutlined";
import EditOutlinedIcon from "@material-ui/icons/EditOutlined";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import HistoryOutlinedIcon from "@material-ui/icons/HistoryOutlined";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import ConfirmationModal from "../ConfirmationModal";

const useStyles = makeStyles(theme => ({
  texto: {
    whiteSpace: "pre-wrap",
    fontSize: 13,
    lineHeight: 1.45,
    color: theme.palette.text.primary,
  },
  meta: {
    fontSize: 11,
    color: theme.palette.text.secondary,
    marginTop: 4,
  },
  aviso: {
    fontSize: 11,
    color: theme.palette.text.secondary,
    fontStyle: "italic",
    marginTop: 4,
  },
  acoes: {
    display: "flex",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 8,
  },
  item: {
    borderTop: `1px solid ${theme.palette.divider}`,
    paddingTop: 8,
    marginTop: 8,
  },
  itemTopo: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
  },
}));

const ROTULO_DO_TIPO = {
  gerado: "Gerado",
  atualizado: "Atualizado",
  regravado: "Regravado",
  editado: "Editado à mão",
};

const dataHora = d =>
  d
    ? new Date(d).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

const descricao = r =>
  `${ROTULO_DO_TIPO[r.kind] || r.kind} em ${dataHora(r.updatedAt)}` +
  (r.user?.name ? ` por ${r.user.name}` : "") +
  (r.messageCount ? ` · ${r.messageCount} mensagens` : "") +
  (r.messagesUntil ? ` até ${dataHora(r.messagesUntil)}` : "");

/**
 * Resumo da conversa por IA, na gaveta "Dados do contato".
 * O primeiro da lista é o atual; os outros são o histórico.
 */
const ContactAiSummary = ({ contactId, ticketId }) => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  const [carregando, setCarregando] = useState(false);
  const [disponivel, setDisponivel] = useState(true);
  const [resumos, setResumos] = useState([]);
  const [gerando, setGerando] = useState(null); // "novo" | "atualizar" | id regravando
  const [editando, setEditando] = useState(null); // { id, texto }
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const [confirmar, setConfirmar] = useState(null); // { tipo, resumo }

  const carregar = useCallback(async () => {
    if (!contactId) return;
    setCarregando(true);
    try {
      const { data } = await api.get(`/contacts/${contactId}/summaries`);
      setDisponivel(Boolean(data.disponivel));
      setResumos(data.resumos || []);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [contactId]);

  useEffect(() => {
    setResumos([]);
    setEditando(null);
    setHistoricoAberto(false);
    carregar();
  }, [carregar]);

  const avisarCortadas = cortadas => {
    if (cortadas > 0) {
      toast.info(`Conversa longa: ${cortadas} mensagens mais antigas ficaram de fora do resumo.`);
    }
  };

  const gerar = async modo => {
    setGerando(modo);
    try {
      const { data } = await api.post(`/contacts/${contactId}/summaries`, { modo, ticketId });
      setResumos(atual => [data.resumo, ...atual]);
      avisarCortadas(data.cortadas);
      toast.success(modo === "atualizar" ? "Resumo atualizado." : "Resumo gerado.");
    } catch (err) {
      toastError(err);
    } finally {
      setGerando(null);
    }
  };

  const regravar = async resumo => {
    setGerando(resumo.id);
    try {
      const { data } = await api.post(`/contact-summaries/${resumo.id}/regravar`);
      setResumos(atual => atual.map(r => (r.id === resumo.id ? data.resumo : r)));
      avisarCortadas(data.cortadas);
      toast.success("Resumo regravado.");
    } catch (err) {
      toastError(err);
    } finally {
      setGerando(null);
    }
  };

  const salvarEdicao = async () => {
    if (!editando) return;
    try {
      const { data } = await api.put(`/contact-summaries/${editando.id}`, { summary: editando.texto });
      setResumos(atual => atual.map(r => (r.id === data.id ? data : r)));
      setEditando(null);
      toast.success("Resumo salvo.");
    } catch (err) {
      toastError(err);
    }
  };

  const apagar = async resumo => {
    try {
      await api.delete(`/contact-summaries/${resumo.id}`);
      setResumos(atual => atual.filter(r => r.id !== resumo.id));
    } catch (err) {
      toastError(err);
    }
  };

  const podeApagar = r => user?.profile === "admin" || r.userId === user?.id;
  const ocupado = gerando !== null;

  const renderTexto = r =>
    editando?.id === r.id ? (
      <>
        <TextField
          value={editando.texto}
          onChange={e => setEditando({ ...editando, texto: e.target.value })}
          multiline
          minRows={6}
          fullWidth
          variant="outlined"
          size="small"
        />
        <div className={classes.acoes}>
          <Button size="small" variant="contained" color="primary" onClick={salvarEdicao}>
            Salvar
          </Button>
          <Button size="small" onClick={() => setEditando(null)}>
            Cancelar
          </Button>
        </div>
      </>
    ) : (
      <Typography component="div" className={classes.texto}>
        {r.summary}
      </Typography>
    );

  const renderAcoesDoItem = r => (
    <div>
      <Tooltip title={disponivel ? "Regravar: refazer este resumo do zero" : "Sem agente de IA ligado"}>
        <span>
          <IconButton
            size="small"
            aria-label="Regravar resumo"
            disabled={ocupado || !disponivel}
            onClick={() => setConfirmar({ tipo: "regravar", resumo: r })}
          >
            {gerando === r.id ? <CircularProgress size={16} /> : <AutorenewOutlinedIcon fontSize="small" />}
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="Editar o texto">
        <span>
          <IconButton
            size="small"
            aria-label="Editar resumo"
            disabled={ocupado}
            onClick={() => setEditando({ id: r.id, texto: r.summary })}
          >
            <EditOutlinedIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      {podeApagar(r) && (
        <Tooltip title="Apagar este resumo">
          <span>
            <IconButton
              size="small"
              aria-label="Apagar resumo"
              disabled={ocupado}
              onClick={() => setConfirmar({ tipo: "apagar", resumo: r })}
            >
              <DeleteOutlineIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      )}
    </div>
  );

  const atual = resumos[0];
  const historico = resumos.slice(1);

  return (
    <div>
      {carregando && !resumos.length ? (
        <CircularProgress size={20} />
      ) : atual ? (
        <>
          <div className={classes.itemTopo}>
            <Typography className={classes.meta}>{descricao(atual)}</Typography>
            {renderAcoesDoItem(atual)}
          </div>
          {renderTexto(atual)}
          <Typography className={classes.aviso}>Gerado por IA — confira antes de usar.</Typography>
        </>
      ) : (
        <Typography className={classes.meta}>
          Nenhum resumo ainda. A IA lê a conversa deste contato e escreve o que ele quer, o que já foi
          combinado e o próximo passo.
        </Typography>
      )}

      {!disponivel && (
        <Typography className={classes.aviso}>
          Esta empresa não tem agente de IA ligado ao CRM, e é ele que gera o resumo.
        </Typography>
      )}

      <div className={classes.acoes}>
        {atual ? (
          <Tooltip title="Lê só as mensagens novas desde o último resumo e salva uma nova versão">
            <span>
              <Button
                size="small"
                variant="contained"
                color="primary"
                disabled={ocupado || !disponivel}
                onClick={() => gerar("atualizar")}
                startIcon={gerando === "atualizar" ? <CircularProgress size={14} /> : null}
              >
                Atualizar resumo
              </Button>
            </span>
          </Tooltip>
        ) : (
          <Button
            size="small"
            variant="contained"
            color="primary"
            disabled={ocupado || !disponivel}
            onClick={() => gerar("novo")}
            startIcon={gerando === "novo" ? <CircularProgress size={14} /> : null}
          >
            Gerar resumo
          </Button>
        )}
        {atual && (
          <Tooltip title="Relê a conversa inteira e salva um resumo novo, do zero">
            <span>
              <Button
                size="small"
                variant="outlined"
                color="primary"
                disabled={ocupado || !disponivel}
                onClick={() => gerar("novo")}
                startIcon={gerando === "novo" ? <CircularProgress size={14} /> : null}
              >
                Gerar do zero
              </Button>
            </span>
          </Tooltip>
        )}
        {historico.length > 0 && (
          <Button
            size="small"
            startIcon={<HistoryOutlinedIcon fontSize="small" />}
            onClick={() => setHistoricoAberto(v => !v)}
          >
            {historicoAberto ? "Esconder histórico" : `Histórico (${historico.length})`}
          </Button>
        )}
      </div>

      <Collapse in={historicoAberto}>
        {historico.map(r => (
          <div key={r.id} className={classes.item}>
            <div className={classes.itemTopo}>
              <Typography className={classes.meta}>{descricao(r)}</Typography>
              {renderAcoesDoItem(r)}
            </div>
            {renderTexto(r)}
          </div>
        ))}
      </Collapse>

      <ConfirmationModal
        title={confirmar?.tipo === "apagar" ? "Apagar este resumo?" : "Regravar este resumo?"}
        open={Boolean(confirmar)}
        onClose={() => setConfirmar(null)}
        onConfirm={() => {
          const alvo = confirmar;
          setConfirmar(null);
          if (alvo?.tipo === "apagar") apagar(alvo.resumo);
          else if (alvo) regravar(alvo.resumo);
        }}
      >
        {confirmar?.tipo === "apagar"
          ? "O resumo sai do histórico e não tem como voltar."
          : "A IA vai reler a conversa do mesmo período e o texto atual deste resumo será substituído."}
      </ConfirmationModal>
    </div>
  );
};

export default ContactAiSummary;
