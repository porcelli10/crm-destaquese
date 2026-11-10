import React, { useCallback, useEffect, useRef, useState } from "react";
import { useHistory } from "react-router-dom";

import { makeStyles } from "@material-ui/core/styles";
import Drawer from "@material-ui/core/Drawer";
import IconButton from "@material-ui/core/IconButton";
import Typography from "@material-ui/core/Typography";
import TextField from "@material-ui/core/TextField";
import InputAdornment from "@material-ui/core/InputAdornment";
import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import Select from "@material-ui/core/Select";
import MenuItem from "@material-ui/core/MenuItem";
import Chip from "@material-ui/core/Chip";
import Collapse from "@material-ui/core/Collapse";
import Button from "@material-ui/core/Button";
import CircularProgress from "@material-ui/core/CircularProgress";
import Tooltip from "@material-ui/core/Tooltip";

import CloseIcon from "@material-ui/icons/Close";
import RefreshIcon from "@material-ui/icons/Refresh";
import SearchIcon from "@material-ui/icons/Search";
import ExpandMoreIcon from "@material-ui/icons/ExpandMore";
import CheckCircleOutlineIcon from "@material-ui/icons/CheckCircleOutline";
import ErrorOutlineIcon from "@material-ui/icons/ErrorOutline";
import OpenInNewIcon from "@material-ui/icons/OpenInNewOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";

/**
 * A gaveta "Execuções de Automação", aberta pelo raio no cabeçalho da coluna.
 *
 * Ela responde o que o log do container respondia e ninguém conseguia ler:
 * *"este lead já recebeu o template?"*, *"por que o cliente foi cutucado duas
 * vezes?"*, *"a automação desta coluna ainda funciona?"*.
 *
 * ## Gaveta, e não uma tela
 *
 * O quadro continua visível ao lado — quem abre isto está olhando uma coluna e
 * quer saber o que aconteceu NELA. Mesma decisão do `KanbanChatDrawer`: cobrir
 * o Kanban com um diálogo tiraria o contexto que motivou abrir.
 *
 * ## O status tem TRÊS valores
 *
 * `sucesso`, `falha` e **`parcial`** — este último porque a fila de ações é
 * best-effort: uma que falha não interrompe as seguintes. Uma automação de três
 * passos em que o template não saiu mas o card se moveu não é nem sucesso nem
 * falha, e colapsar isso esconderia justamente o caso que se veio investigar.
 *
 * O chevron abre a lista de ações daquela execução, que é onde o motivo da
 * falha está escrito ("janela de 24h fechada", "nenhum agente configurado").
 */

const LARGURA = 480;

/** O rótulo e a cor de cada status, numa implementação só. */
const STATUS = {
  sucesso: { rotulo: "Sucesso", cor: "ok" },
  parcial: { rotulo: "Parcial", cor: "parcial" },
  falha: { rotulo: "Falha", cor: "erro" },
};

const GATILHOS = {
  on_enter: "entrada no card",
  on_leave: "saída do card",
  on_accept: "atendimento aceito",
  idle: "tempo na coluna",
  retroactive: "execução nos cards já na coluna",
  recurring: "execução recorrente",
  client_waiting: "cliente sem resposta da equipe",
  // Não é automação: o próprio sistema enviou (conversão da Meta no
  // agendamento/venda). Aparece aqui para ninguém concluir que "não foi".
  system: "enviado pelo sistema, sem automação",
};

const useStyles = makeStyles((theme) => ({
  paper: {
    width: LARGURA,
    maxWidth: "100vw",
    display: "flex",
    flexDirection: "column",
    backgroundColor: theme.palette.superficie,
  },
  cabecalho: {
    display: "flex",
    alignItems: "flex-start",
    gap: theme.spacing(1),
    padding: theme.spacing(2, 2, 1.5),
    borderBottom: `1px solid ${theme.palette.borda}`,
  },
  titulo: { fontWeight: 700, fontSize: "1.05rem", lineHeight: 1.2 },
  subtitulo: {
    fontSize: "0.8rem",
    color: theme.palette.tintaSuave,
    marginTop: 2,
  },
  filtros: {
    padding: theme.spacing(1.5, 2),
    display: "flex",
    flexDirection: "column",
    gap: theme.spacing(1),
    borderBottom: `1px solid ${theme.palette.bordaSuave}`,
  },
  linhaDeFiltros: { display: "flex", gap: theme.spacing(1) },
  lista: {
    flex: 1,
    overflowY: "auto",
    padding: theme.spacing(1.5, 2, 3),
    display: "flex",
    flexDirection: "column",
    gap: theme.spacing(1),
  },
  cartao: {
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 8,
    padding: theme.spacing(1.25, 1.5),
    backgroundColor: theme.palette.superficie2,
  },
  cartaoTopo: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.spacing(1),
  },
  nome: { fontWeight: 700, fontSize: "0.9rem" },
  automacao: { fontSize: "0.82rem", marginTop: 2 },
  quando: {
    fontSize: "0.75rem",
    color: theme.palette.tintaSuave,
    marginTop: 2,
  },
  selo: { height: 22, fontSize: "0.7rem", fontWeight: 700 },
  ok: {
    backgroundColor: "rgba(46,125,50,0.14)",
    color: theme.palette.type === "dark" ? "#8BD08F" : "#2E7D32",
  },
  parcial: {
    backgroundColor: "rgba(237,108,2,0.16)",
    color: theme.palette.type === "dark" ? "#F0B27A" : "#B45309",
  },
  erro: {
    backgroundColor: "rgba(198,40,40,0.14)",
    color: theme.palette.type === "dark" ? "#F1948A" : "#C62828",
  },
  acoes: {
    marginTop: theme.spacing(1),
    paddingTop: theme.spacing(1),
    borderTop: `1px dashed ${theme.palette.bordaSuave}`,
    display: "flex",
    flexDirection: "column",
    gap: 4,
  },
  acao: {
    display: "flex",
    alignItems: "flex-start",
    gap: 6,
    fontSize: "0.78rem",
  },
  motivo: { color: theme.palette.tintaSuave },
  iconeOk: { fontSize: 15, marginTop: 1, color: "#2E7D32" },
  iconeErro: { fontSize: 15, marginTop: 1, color: "#C62828" },
  vazio: {
    padding: theme.spacing(4, 2),
    textAlign: "center",
    color: theme.palette.tintaSuave,
    fontSize: "0.85rem",
  },
  centro: { display: "flex", justifyContent: "center", padding: 16 },
}));

/** "há 37 minutos", como no print. Sem biblioteca: são quatro faixas. */
const desdeQuando = (iso) => {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "";
  const min = Math.floor(ms / 60000);
  if (min < 1) return "agora mesmo";
  if (min < 60) return `há ${min} minuto${min === 1 ? "" : "s"}`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há cerca de ${h} hora${h === 1 ? "" : "s"}`;
  const d = Math.floor(h / 24);
  return `há ${d} dia${d === 1 ? "" : "s"}`;
};

const AutomationRunsDrawer = ({ open, onClose, coluna, automacoes = [] }) => {
  const classes = useStyles();
  const history = useHistory();

  const [runs, setRuns] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [aberto, setAberto] = useState({});

  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [automationId, setAutomationId] = useState("");
  const [status, setStatus] = useState("");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");

  const colunaId = coluna?.id ?? null;

  // O debounce é do TEXTO digitado, não do carregamento: sem isso, cada tecla
  // vira uma requisição — e trocar de filtro passaria a esperar meio segundo.
  useEffect(() => {
    const t = setTimeout(() => setBuscaAplicada(busca), 500);
    return () => clearTimeout(t);
  }, [busca]);

  const carregar = useCallback(
    async (paginaAlvo) => {
      if (!open || !colunaId) return;
      setCarregando(true);
      try {
        const { data } = await api.get("/kanban-automations/runs", {
          params: {
            tagId: colunaId,
            pageNumber: paginaAlvo,
            ...(automationId ? { automationId } : {}),
            ...(status ? { status } : {}),
            ...(de ? { from: de } : {}),
            ...(ate ? { to: ate } : {}),
            ...(buscaAplicada ? { searchParam: buscaAplicada } : {}),
          },
        });
        // A página 1 SUBSTITUI; as seguintes acrescentam. Acumular na 1 faria
        // trocar de filtro empilhar o resultado antigo embaixo do novo.
        setRuns((antes) =>
          paginaAlvo === 1 ? data.runs : [...antes, ...data.runs]
        );
        setHasMore(data.hasMore);
      } catch (err) {
        toastError(err);
      } finally {
        setCarregando(false);
      }
    },
    [open, colunaId, automationId, status, de, ate, buscaAplicada]
  );

  // Qualquer mudança de filtro volta para a página 1 — senão a lista nova
  // começaria no offset da anterior e pareceria vazia.
  useEffect(() => {
    setPagina(1);
    setAberto({});
    carregar(1);
  }, [carregar]);

  const verMais = () => {
    const proxima = pagina + 1;
    setPagina(proxima);
    carregar(proxima);
  };

  const recarregarRef = useRef();
  recarregarRef.current = () => {
    setPagina(1);
    carregar(1);
  };

  const abrirConversa = (run) => {
    if (run.uuid) history.push(`/tickets/${run.uuid}`);
  };

  const semFiltro =
    !automationId && !status && !de && !ate && !buscaAplicada;

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      classes={{ paper: classes.paper }}
    >
      <div className={classes.cabecalho}>
        <div style={{ flex: 1 }}>
          <Typography className={classes.titulo}>
            Execuções de Automação
          </Typography>
          <Typography className={classes.subtitulo}>
            {coluna?.name || ""}
          </Typography>
        </div>
        <Tooltip title="Atualizar">
          <span>
            <IconButton
              size="small"
              onClick={() => recarregarRef.current()}
              disabled={carregando}
              aria-label="Atualizar execuções"
            >
              <RefreshIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
        <IconButton size="small" onClick={onClose} aria-label="Fechar">
          <CloseIcon fontSize="small" />
        </IconButton>
      </div>

      <div className={classes.filtros}>
        <TextField
          placeholder="Pesquisar por nome ou número..."
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          variant="outlined"
          size="small"
          fullWidth
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" color="disabled" />
              </InputAdornment>
            ),
          }}
        />

        <div className={classes.linhaDeFiltros}>
          <FormControl variant="outlined" size="small" style={{ flex: 1 }}>
            <InputLabel>Automação</InputLabel>
            <Select
              value={automationId}
              onChange={(e) => setAutomationId(e.target.value)}
              label="Automação"
            >
              <MenuItem value="">Todas</MenuItem>
              {automacoes.map((a) => (
                <MenuItem key={a.id} value={a.id}>
                  {a.name || `Automação ${a.id}`}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <FormControl variant="outlined" size="small" style={{ flex: 1 }}>
            <InputLabel>Status</InputLabel>
            <Select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              label="Status"
            >
              <MenuItem value="">Todos</MenuItem>
              <MenuItem value="sucesso">Sucesso</MenuItem>
              <MenuItem value="parcial">Parcial</MenuItem>
              <MenuItem value="falha">Falha</MenuItem>
            </Select>
          </FormControl>
        </div>

        <div className={classes.linhaDeFiltros}>
          <TextField
            label="De"
            type="date"
            value={de}
            onChange={(e) => setDe(e.target.value)}
            variant="outlined"
            size="small"
            style={{ flex: 1 }}
            InputLabelProps={{ shrink: true }}
          />
          <TextField
            label="Até"
            type="date"
            value={ate}
            onChange={(e) => setAte(e.target.value)}
            variant="outlined"
            size="small"
            style={{ flex: 1 }}
            InputLabelProps={{ shrink: true }}
          />
        </div>
      </div>

      <div className={classes.lista}>
        {runs.map((run) => {
          const meta = STATUS[run.status] || STATUS.falha;
          const expandido = Boolean(aberto[run.id]);
          return (
            <div key={run.id} className={classes.cartao}>
              <div className={classes.cartaoTopo}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Typography className={classes.nome} noWrap>
                    {run.contactName || run.contactNumber || "Sem contato"}
                  </Typography>
                  <Typography className={classes.automacao}>
                    {`${run.event === "system" ? "Sistema" : "Automação"}: ${run.automationName || "—"}`}
                  </Typography>
                  <Typography className={classes.quando}>
                    {desdeQuando(run.createdAt)}
                    {run.event && GATILHOS[run.event]
                      ? ` · ${GATILHOS[run.event]}`
                      : ""}
                  </Typography>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                  <Chip
                    size="small"
                    label={meta.rotulo}
                    className={`${classes.selo} ${classes[meta.cor]}`}
                  />
                  <IconButton
                    size="small"
                    onClick={() =>
                      setAberto((a) => ({ ...a, [run.id]: !a[run.id] }))
                    }
                    aria-label={expandido ? "Recolher" : "Ver as ações"}
                    style={{
                      transform: expandido ? "rotate(180deg)" : "none",
                      transition: "transform .15s",
                    }}
                  >
                    <ExpandMoreIcon fontSize="small" />
                  </IconButton>
                </div>
              </div>

              <Collapse in={expandido} unmountOnExit>
                <div className={classes.acoes}>
                  {run.acoes.length === 0 && (
                    <Typography className={classes.motivo} variant="caption">
                      Sem detalhe das ações nesta execução.
                    </Typography>
                  )}
                  {run.acoes.map((acao, i) => (
                    <div className={classes.acao} key={`${run.id}-${i}`}>
                      {acao.ok ? (
                        <CheckCircleOutlineIcon className={classes.iconeOk} />
                      ) : (
                        <ErrorOutlineIcon className={classes.iconeErro} />
                      )}
                      <span>
                        {acao.type}
                        {acao.motivo ? (
                          <span className={classes.motivo}>
                            {` — ${acao.motivo}`}
                          </span>
                        ) : null}
                      </span>
                    </div>
                  ))}
                  {run.uuid && (
                    <Button
                      size="small"
                      color="primary"
                      startIcon={<OpenInNewIcon fontSize="small" />}
                      onClick={() => abrirConversa(run)}
                      style={{ alignSelf: "flex-start", marginTop: 4 }}
                    >
                      Abrir conversa
                    </Button>
                  )}
                </div>
              </Collapse>
            </div>
          );
        })}

        {carregando && (
          <div className={classes.centro}>
            <CircularProgress size={22} />
          </div>
        )}

        {!carregando && runs.length === 0 && (
          <div className={classes.vazio}>
            {semFiltro
              ? "Nenhuma automação rodou nesta coluna ainda. O registro começa no dia em que esta tela entrou no ar — o que aconteceu antes não foi guardado."
              : "Nenhuma execução com esses filtros."}
          </div>
        )}

        {!carregando && hasMore && (
          <Button onClick={verMais} color="primary" size="small">
            Carregar mais
          </Button>
        )}
      </div>
    </Drawer>
  );
};

export default AutomationRunsDrawer;
