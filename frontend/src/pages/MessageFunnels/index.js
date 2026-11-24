import React, { useCallback, useContext, useEffect, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import IconButton from "@material-ui/core/IconButton";
import Paper from "@material-ui/core/Paper";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import EditOutlinedIcon from "@material-ui/icons/EditOutlined";
import { toast } from "react-toastify";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import ConfirmationModal from "../../components/ConfirmationModal";
import MessageFunnelModal from "../../components/MessageFunnelModal";
import { AuthContext } from "../../context/Auth/AuthContext";
import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  area: { padding: theme.spacing(2), display: "flex", flexDirection: "column" },
  bloco: { marginTop: theme.spacing(3) },
  sequencia: { color: theme.palette.tintaSuave, fontSize: 12 },
  parado: { color: theme.palette.error.main },
}));

const ROTULO_DO_CANAL = {
  whatsapp: "WhatsApp",
  sms: "SMS",
  email: "E-mail",
  ligacao: "📞 Ligação (IA)",
};

const ROTULO_DO_STATUS = {
  andando: "Andando",
  concluido: "Concluído",
  parado: "Parado",
};

const formatarData = (valor) =>
  valor ? new Date(valor).toLocaleString("pt-BR") : "—";

const tempo = (minutos) => {
  const m = Number(minutos) || 0;
  if (m === 0) return "na hora";
  if (m < 60) return `+${m}min`;
  if (m < 1440) return `+${Math.round((m / 60) * 10) / 10}h`;
  return `+${Math.round((m / 1440) * 10) / 10}d`;
};

/**
 * Funis de mensagem: a sequência que uma coluna do Kanban dispara.
 *
 * **Admin**, a mesma régua das automações: um funil manda mensagem para o
 * cliente da loja e gasta dinheiro dela. Quem não é admin vê a explicação, e
 * não uma tela vazia que parece defeito.
 */
const MessageFunnels = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const ehAdmin = user?.profile === "admin";

  const [funis, setFunis] = useState([]);
  const [execucoes, setExecucoes] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [emEdicao, setEmEdicao] = useState(null);
  const [modalAberto, setModalAberto] = useState(false);
  const [aApagar, setAApagar] = useState(null);

  const carregar = useCallback(async () => {
    if (!ehAdmin) {
      setCarregando(false);
      return;
    }

    setCarregando(true);

    try {
      const [f, e] = await Promise.all([
        api.get("/funnels", { params: { all: true } }),
        api.get("/funnels/runs"),
      ]);
      setFunis(f.data?.funnels || []);
      setExecucoes(e.data?.execucoes || []);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [ehAdmin]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const handleApagar = async () => {
    if (!aApagar) return;

    try {
      await api.delete(`/funnels/${aApagar.id}`);
      toast.success("Funil removido.");
      carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setAApagar(null);
    }
  };

  if (!ehAdmin) {
    return (
      <MainContainer>
        <MainHeader>
          <Title>Funis de mensagem</Title>
        </MainHeader>
        <div className={classes.area}>
          <Typography variant="body2" color="textSecondary">
            Só o administrador monta funis — eles mandam mensagem para os
            clientes da loja e gastam o crédito dela.
          </Typography>
        </div>
      </MainContainer>
    );
  }

  return (
    <MainContainer>
      <MainHeader>
        <Title subtitle="Sequências de mensagem que uma coluna do Kanban dispara, com imagem e áudio.">
          Funis de mensagem
        </Title>
        <MainHeaderButtonsWrapper>
          <Button
            variant="contained"
            color="primary"
            onClick={() => {
              setEmEdicao(null);
              setModalAberto(true);
            }}
          >
            Novo funil
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      <div className={classes.area}>
        <Paper variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Funil</TableCell>
                <TableCell>Sequência</TableCell>
                <TableCell align="center">Ao responder</TableCell>
                <TableCell align="center">Situação</TableCell>
                <TableCell align="right">Ações</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {carregando && <TableRowSkeleton columns={5} />}

              {!carregando && funis.length === 0 && (
                <EmptyState
                  colSpan={5}
                  title="Nenhum funil ainda"
                  description="Crie um funil e aponte uma coluna do Kanban para ele: o card entra, e o lead recebe a sequência."
                />
              )}

              {funis.map((f) => (
                <TableRow key={f.id}>
                  <TableCell>
                    <div>{f.name}</div>
                    {f.description && (
                      <div className={classes.sequencia}>{f.description}</div>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className={classes.sequencia}>
                      {(f.steps || [])
                        .slice()
                        .sort((a, b) => a.position - b.position)
                        .map(
                          (p) =>
                            `${tempo(p.delayMinutes)} ${
                              ROTULO_DO_CANAL[p.channel] || p.channel
                            }${p.media ? ` (${p.media.mediaType})` : ""}`
                        )
                        .join("  ·  ") || "sem passos"}
                    </div>
                  </TableCell>
                  <TableCell align="center">
                    {f.stopOnReply ? "Para" : "Continua"}
                  </TableCell>
                  <TableCell align="center">
                    <Chip
                      size="small"
                      label={f.active ? "Ativo" : "Desligado"}
                      color={f.active ? "primary" : "default"}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Tooltip title="Editar">
                      <IconButton
                        size="small"
                        aria-label={`Editar o funil ${f.name}`}
                        onClick={() => {
                          setEmEdicao(f);
                          setModalAberto(true);
                        }}
                      >
                        <EditOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Excluir">
                      <IconButton
                        size="small"
                        aria-label={`Excluir o funil ${f.name}`}
                        onClick={() => setAApagar(f)}
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Paper>

        {/*
          As execuções: é aqui que se responde "este lead já entrou no funil?"
          e "por que ele parou no passo 2?". Sem isso as duas perguntas só têm
          resposta no log do container, e o log some.
        */}
        <div className={classes.bloco}>
          <Typography variant="subtitle1" gutterBottom>
            <strong>Últimas execuções</strong>
          </Typography>

          <Paper variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Quando</TableCell>
                  <TableCell>Funil</TableCell>
                  <TableCell>Contato</TableCell>
                  <TableCell>Coluna</TableCell>
                  <TableCell>Situação</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {carregando && <TableRowSkeleton columns={5} />}

                {!carregando && execucoes.length === 0 && (
                  <EmptyState
                    colSpan={5}
                    title="Nenhuma execução ainda"
                    description="O registro começa quando a primeira coluna com funil receber um card."
                  />
                )}

                {execucoes.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{formatarData(r.startedAt)}</TableCell>
                    <TableCell>{r.funnelName || "—"}</TableCell>
                    <TableCell>
                      {r.ticket?.contact?.name ||
                        r.ticket?.contact?.number ||
                        "—"}
                    </TableCell>
                    <TableCell>{r.tag?.name || "—"}</TableCell>
                    <TableCell>
                      <span
                        className={r.status === "parado" ? classes.parado : undefined}
                      >
                        {ROTULO_DO_STATUS[r.status] || r.status}
                      </span>
                      {r.stoppedReason && (
                        <div className={classes.sequencia}>
                          {r.stoppedReason}
                          {r.stoppedAtPosition !== null &&
                          r.stoppedAtPosition !== undefined
                            ? ` (passo ${r.stoppedAtPosition + 1})`
                            : ""}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Paper>
        </div>
      </div>

      <MessageFunnelModal
        open={modalAberto}
        funnel={emEdicao}
        onClose={() => setModalAberto(false)}
        onSaved={carregar}
      />

      <ConfirmationModal
        title={aApagar ? `Excluir o funil "${aApagar.name}"?` : ""}
        open={Boolean(aApagar)}
        onClose={() => setAApagar(null)}
        onConfirm={handleApagar}
      >
        As colunas que apontam para ele param de disparar, e as sequências em
        andamento são encerradas. O histórico de execuções continua, com o nome
        do funil guardado. Para pausar sem quebrar nada, desligue em vez de
        excluir.
      </ConfirmationModal>
    </MainContainer>
  );
};

export default MessageFunnels;
