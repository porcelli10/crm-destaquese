import React, { useCallback, useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import Grid from "@material-ui/core/Grid";
import InputAdornment from "@material-ui/core/InputAdornment";
import Paper from "@material-ui/core/Paper";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import SearchIcon from "@material-ui/icons/Search";
import CheckCircleOutlineIcon from "@material-ui/icons/CheckCircleOutline";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import Title from "../../components/Title";
import EmptyState from "../../components/EmptyState";
import ConfirmationModal from "../../components/ConfirmationModal";
import TaskItem from "../../components/TaskItem";
import TaskModal from "../../components/TaskModal";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import { SocketContext } from "../../context/Socket/SocketContext";
import { AuthContext } from "../../context/Auth/AuthContext";
import {
  mensagemAoAlternar,
  situacaoDaTarefa,
  SITUACOES,
} from "../../helpers/tarefas";

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1.5),
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  faixa: {
    display: "flex",
    flexWrap: "wrap",
    gap: 6,
    alignItems: "center",
    padding: theme.spacing(0, 0, 1.5),
  },
  separador: {
    width: 1,
    height: 20,
    backgroundColor: theme.palette.borda,
    margin: theme.spacing(0, 0.5),
  },
  pilula: {
    height: 26,
    borderRadius: 13,
    fontSize: 12,
    fontWeight: 600,
    color: theme.palette.tintaSuave,
    backgroundColor: "transparent",
    border: `1px solid ${theme.palette.borda}`,
    "&:hover, &:focus": {
      backgroundColor: theme.palette.marcaSuave,
    },
  },
  pilulaAtiva: {
    color: theme.palette.primary.main,
    backgroundColor: theme.palette.marcaSuaveForte,
    borderColor: "transparent",
    "&:hover, &:focus": {
      backgroundColor: theme.palette.marcaSuaveForte,
    },
  },
  grupo: {
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.tintaFraca,
    margin: theme.spacing(1.5, 0, 0.75),
    display: "flex",
    alignItems: "center",
    gap: 6,
  },
  ponto: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  lista: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
    maxWidth: 900,
  },
  mais: {
    marginTop: theme.spacing(1.5),
    alignSelf: "flex-start",
  },
}));

const ESCOPOS = [
  { valor: "minhas", rotulo: "Minhas" },
  { valor: "todas", rotulo: "Da equipe" },
];

const SITUACOES_DA_LISTA = [
  { valor: "pendentes", rotulo: "Pendentes" },
  { valor: "vencidas", rotulo: "Vencidas" },
  { valor: "hoje", rotulo: "Hoje" },
  { valor: "concluidas", rotulo: "Concluídas" },
];

// A ordem dos grupos na lista de pendentes: o que já venceu vem primeiro.
const ORDEM_DOS_GRUPOS = ["vencida", "hoje", "futura", "sem_prazo", "concluida"];
const ROTULO_DO_GRUPO = {
  vencida: "Vencidas",
  hoje: "Hoje",
  futura: "Agendadas",
  sem_prazo: "Sem prazo",
  concluida: "Concluídas",
};

/**
 * A aba Tarefas.
 *
 * Até 2026-09-21 era um `localStorage` no navegador de cada pessoa — nada no
 * servidor, nada que outra pessoa visse, nada que apitasse. Agora a tarefa
 * tem prazo (dia e hora), responsável, aviso na hora marcada e vínculo com o
 * atendimento — e o mesmo registro aparece no card do Kanban e ao lado da
 * conversa.
 *
 * - "Minhas" é o padrão: sou o responsável, ou criei e ela não tem dono.
 *   "Da equipe" mostra tudo — tarefa é patrimônio da equipe, como a resposta
 *   rápida.
 * - Pendentes vêm agrupadas por situação (vencidas → hoje → agendadas → sem
 *   prazo), com o prazo mais próximo primeiro dentro de cada grupo. É a
 *   ordem do servidor; a tela só põe o cabeçalho.
 * - Escuta `company-<id>-task`: o que um colega criar, concluir ou apagar
 *   aparece sem F5.
 */
const ToDoList = () => {
  const classes = useStyles();
  const socketManager = useContext(SocketContext);
  const { user } = useContext(AuthContext);

  const [escopo, setEscopo] = useState("minhas");
  const [situacao, setSituacao] = useState("pendentes");
  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [tarefas, setTarefas] = useState([]);
  const [count, setCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [carregando, setCarregando] = useState(false);
  const [modal, setModal] = useState({ open: false, task: null, proximaDe: null });
  const [apagando, setApagando] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setBuscaAplicada(busca.trim()), 400);
    return () => clearTimeout(t);
  }, [busca]);

  const carregar = useCallback(
    async (paginaPedida = 1) => {
      setCarregando(true);
      try {
        const { data } = await api.get("/tasks", {
          params: {
            escopo,
            situacao,
            searchParam: buscaAplicada || undefined,
            pageNumber: paginaPedida,
            pageSize: 30,
          },
        });
        setTarefas((anterior) =>
          paginaPedida === 1 ? data.tasks : [...anterior, ...data.tasks]
        );
        setCount(data.count);
        setHasMore(data.hasMore);
        setPagina(paginaPedida);
      } catch (err) {
        toastError(err);
      } finally {
        setCarregando(false);
      }
    },
    [escopo, situacao, buscaAplicada]
  );

  useEffect(() => {
    carregar(1);
  }, [carregar]);

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);
    if (!socket) return undefined;
    // Recarrega a página 1 a cada mudança: a lista é pequena e a régua de
    // "minhas"/"vencidas" é do servidor — remendar o estado local aqui seria
    // uma segunda implementação dela.
    const aoMudar = () => carregar(1);
    socket.on(`company-${companyId}-task`, aoMudar);
    return () => {
      socket.off(`company-${companyId}-task`, aoMudar);
    };
  }, [socketManager, carregar]);

  const alternar = async (task) => {
    try {
      const { data } = await api.put(`/tasks/${task.id}`, {
        status: task.status === "concluida" ? "pendente" : "concluida",
      });
      // Concluir uma tarefa única abre a próxima atividade no centro da tela,
      // já com o cliente e o responsável — a recorrente não, porque a próxima
      // vez dela já existe e a janela apareceria a cada repetição.
      const concluiu = task.status !== "concluida" && data?.status === "concluida";
      if (concluiu) setModal({ open: true, task: null, proximaDe: task });
      else toast.success(mensagemAoAlternar(task, data));
      carregar(1);
    } catch (err) {
      toastError(err);
    }
  };

  const apagar = async () => {
    if (!apagando) return;
    try {
      await api.delete(`/tasks/${apagando.id}`);
      toast.success("Tarefa excluída.");
      setApagando(null);
      carregar(1);
    } catch (err) {
      toastError(err);
    }
  };

  // Agrupa pela situação calculada AGORA — a mesma régua do servidor, mas
  // recalculada na tela para a tarefa das 14h virar "vencida" às 14:01 sem
  // reconsultar.
  const grupos = ORDEM_DOS_GRUPOS.map((chave) => ({
    chave,
    itens: tarefas.filter((t) => situacaoDaTarefa(t) === chave),
  })).filter((g) => g.itens.length);

  const podeApagar = (t) =>
    user?.profile === "admin" ||
    Number(t.userId) === Number(user?.id) ||
    Number(t.createdBy) === Number(user?.id);

  const subtitulo = carregando && !tarefas.length
    ? "carregando…"
    : `${count} tarefa${count === 1 ? "" : "s"}`;

  return (
    <MainContainer>
      <TaskModal
        open={modal.open}
        task={modal.task}
        proximaDe={modal.proximaDe}
        onClose={() => setModal({ open: false, task: null, proximaDe: null })}
        onSaved={() => carregar(1)}
      />
      <ConfirmationModal
        title="Excluir esta tarefa?"
        open={!!apagando}
        onClose={() => setApagando(null)}
        onConfirm={apagar}
      >
        {apagando?.title}
      </ConfirmationModal>

      <MainHeader>
        <Grid style={{ width: "99.6%" }} container>
          <Grid xs={12} md={8} item>
            <Title subtitle={subtitulo}>Tarefas</Title>
          </Grid>
          <Grid xs={12} md={4} item>
            <Grid spacing={2} container>
              <Grid xs={6} sm={6} item>
                <TextField
                  fullWidth
                  variant="outlined"
                  size="small"
                  placeholder="Buscar"
                  type="search"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  InputProps={{
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon fontSize="small" color="disabled" />
                      </InputAdornment>
                    ),
                  }}
                />
              </Grid>
              <Grid xs={6} sm={6} item>
                <Button
                  fullWidth
                  variant="contained"
                  color="primary"
                  onClick={() => setModal({ open: true, task: null })}
                >
                  Nova tarefa
                </Button>
              </Grid>
            </Grid>
          </Grid>
        </Grid>
      </MainHeader>

      <Paper className={classes.mainPaper} variant="outlined">
        <div className={classes.faixa} role="tablist" aria-label="Filtros das tarefas">
          {ESCOPOS.map((e) => (
            <Chip
              key={e.valor}
              size="small"
              clickable
              role="tab"
              aria-selected={escopo === e.valor}
              label={e.rotulo}
              onClick={() => setEscopo(e.valor)}
              className={`${classes.pilula} ${escopo === e.valor ? classes.pilulaAtiva : ""}`}
            />
          ))}
          <span className={classes.separador} />
          {SITUACOES_DA_LISTA.map((s) => (
            <Chip
              key={s.valor}
              size="small"
              clickable
              role="tab"
              aria-selected={situacao === s.valor}
              label={s.rotulo}
              onClick={() => setSituacao(s.valor)}
              className={`${classes.pilula} ${situacao === s.valor ? classes.pilulaAtiva : ""}`}
            />
          ))}
        </div>

        {!carregando && !tarefas.length ? (
          <EmptyState
            icon={<CheckCircleOutlineIcon />}
            title={
              buscaAplicada
                ? "Nenhuma tarefa com esse texto"
                : situacao === "concluidas"
                ? "Nenhuma tarefa concluída ainda"
                : situacao === "vencidas"
                ? "Nada vencido"
                : "Nenhuma tarefa pendente"
            }
            description={
              buscaAplicada
                ? "Tente outra palavra, ou troque o filtro."
                : "Crie uma tarefa com dia e hora e o responsável recebe o aviso no painel na hora marcada. De dentro de uma conversa ou de um card do Kanban, a tarefa fica amarrada ao lead."
            }
          />
        ) : (
          <div className={classes.lista}>
            {grupos.map((g) => (
              <React.Fragment key={g.chave}>
                {situacao !== "concluidas" && (
                  <Typography className={classes.grupo}>
                    <span
                      className={classes.ponto}
                      style={{ backgroundColor: SITUACOES[g.chave].cor }}
                    />
                    {ROTULO_DO_GRUPO[g.chave]} · {g.itens.length}
                  </Typography>
                )}
                {g.itens.map((t) => (
                  <TaskItem
                    key={t.id}
                    task={t}
                    onToggle={alternar}
                    onEdit={(task) => setModal({ open: true, task })}
                    onDelete={podeApagar(t) ? setApagando : undefined}
                  />
                ))}
              </React.Fragment>
            ))}
            {hasMore && (
              <Button
                className={classes.mais}
                size="small"
                variant="outlined"
                color="primary"
                disabled={carregando}
                onClick={() => carregar(pagina + 1)}
              >
                Carregar mais
              </Button>
            )}
          </div>
        )}
      </Paper>
    </MainContainer>
  );
};

export default ToDoList;
