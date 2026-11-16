import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import Paper from "@material-ui/core/Paper";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import InputAdornment from "@material-ui/core/InputAdornment";
import Button from "@material-ui/core/Button";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import Tabs from "@material-ui/core/Tabs";
import Tab from "@material-ui/core/Tab";
import SearchIcon from "@material-ui/icons/Search";
import TwoWheelerOutlinedIcon from "@material-ui/icons/TwoWheelerOutlined";
import PeopleOutlineIcon from "@material-ui/icons/PeopleOutline";
import LinkIcon from "@material-ui/icons/Link";
import EditOutlinedIcon from "@material-ui/icons/EditOutlined";
import CloseIcon from "@material-ui/icons/Close";
import RoomOutlinedIcon from "@material-ui/icons/RoomOutlined";
import { toast } from "react-toastify";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import ConfirmationModal from "../../components/ConfirmationModal";
import DeliveryModal from "../../components/DeliveryModal";
import CouriersModal from "../../components/CouriersModal";
import MapaAoVivo from "../../components/MapaAoVivo";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import { SocketContext } from "../../context/Socket/SocketContext";
import copiarTexto from "../../helpers/copiarTexto";
import { distanciaTexto, haQuanto } from "../../helpers/mapa";

const useStyles = makeStyles((theme) => ({
  mainPaper: { flex: 1, padding: theme.spacing(1), overflowY: "auto", ...theme.scrollbarStyles },
  mapa: { marginBottom: theme.spacing(1) },
  sub: { fontSize: 12, opacity: 0.7 },
  acoes: { whiteSpace: "nowrap" },
  selecionada: { backgroundColor: theme.palette.action.selected },
}));

export const SITUACOES = {
  aguardando: { rotulo: "Aguardando saída", cor: "#6B7280" },
  a_caminho: { rotulo: "A caminho", cor: "#2563EB" },
  chegando: { rotulo: "Chegando", cor: "#D97706" },
  concluida: { rotulo: "Concluída", cor: "#16A34A" },
  cancelada: { rotulo: "Cancelada", cor: "#DC2626" },
};

const hora = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");

/** Resultado do aviso ao cliente: mostra o motivo e oferece o link. */
export const relatarEnvio = (envio, entrega) => {
  if (!envio) return;
  if (envio.enviado) {
    toast.success("Cliente avisado pelo WhatsApp.");
    return;
  }
  toast.warn(`Cliente não avisado: ${envio.motivo || "motivo desconhecido"}`);
  if (entrega?.link) copiarTexto(entrega.link).then((ok) => ok && toast.info("O link de acompanhamento foi copiado."));
};

/**
 * Entregas e buscas com motoboy. O mapa no topo mostra quem está em rota
 * agora; o cliente acompanha pelo link que recebe ao sair.
 */
const Deliveries = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const socketManager = useContext(SocketContext);
  const admin = user.profile === "admin";

  const [aba, setAba] = useState("andamento");
  const [busca, setBusca] = useState("");
  const [lista, setLista] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [selecionada, setSelecionada] = useState(null);
  const [trajeto, setTrajeto] = useState([]);
  const [modal, setModal] = useState({ aberto: false, entrega: null });
  const [motoboysAberto, setMotoboysAberto] = useState(false);
  const [confirmar, setConfirmar] = useState(null);
  const [, setTique] = useState(0);

  const carregar = useCallback(
    async (silencioso = false) => {
      if (!silencioso) setCarregando(true);
      try {
        const { data } = await api.get("/deliveries", {
          params: { situacao: aba, searchParam: busca || undefined },
        });
        setLista(data);
      } catch (err) {
        if (!silencioso) toastError(err);
      } finally {
        if (!silencioso) setCarregando(false);
      }
    },
    [aba, busca]
  );

  useEffect(() => {
    const t = setTimeout(() => carregar(), busca ? 400 : 0);
    return () => clearTimeout(t);
  }, [carregar, busca]);

  // Socket avisa de cada posição; um relógio de 15 s cobre a queda do socket
  // e atualiza o "há X s" da tela.
  const recarregar = useRef(carregar);
  recarregar.current = carregar;
  useEffect(() => {
    const socket = socketManager.getSocket(user.companyId);
    let espera = null;
    socket.on(`company-${user.companyId}-delivery`, () => {
      if (espera) return;
      espera = setTimeout(() => {
        espera = null;
        recarregar.current(true);
      }, 1500);
    });
    const relogio = setInterval(() => {
      setTique((t) => t + 1);
      recarregar.current(true);
    }, 15000);
    return () => {
      clearInterval(relogio);
      if (espera) clearTimeout(espera);
      socket.disconnect();
    };
  }, [socketManager, user]);

  // Trajeto da entrega selecionada.
  useEffect(() => {
    if (!selecionada) {
      setTrajeto([]);
      return undefined;
    }
    let ativo = true;
    api
      .get(`/deliveries/${selecionada}`)
      .then(({ data }) => ativo && setTrajeto(data.trajeto || []))
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, [selecionada, lista]);

  const emRota = lista.filter((e) => ["a_caminho", "chegando"].includes(e.status));
  const daSelecionada = lista.find((e) => e.id === selecionada);

  const motoboysNoMapa = useMemo(() => {
    const vistos = new Map();
    lista.filter((e) => ["a_caminho", "chegando"].includes(e.status)).forEach((e) => {
      const c = e.courier;
      if (!c || c.lastLat === null || vistos.has(c.id)) return;
      vistos.set(c.id, {
        id: c.id,
        lat: c.lastLat,
        lng: c.lastLng,
        rotulo: (c.name || "?").trim().charAt(0).toUpperCase(),
        titulo: `${c.name} · ${haQuanto(c.lastAt)}`,
        cor: c.semSinal ? "#9CA3AF" : undefined,
      });
    });
    return Array.from(vistos.values());
  }, [lista]);

  const acao = async (entrega, rota, corpo, msg) => {
    try {
      const { data } = await api.post(`/deliveries/${entrega.id}/${rota}`, corpo || {});
      if (msg) toast.success(msg);
      relatarEnvio(data.envio, data.entrega);
      carregar(true);
    } catch (err) {
      toastError(err);
    }
  };

  const copiarLink = async (e) => {
    if (!e.link) {
      toast.error("FRONTEND_URL não configurada no servidor.");
      return;
    }
    (await copiarTexto(e.link)) ? toast.success("Link de acompanhamento copiado.") : toast.error("Não consegui copiar.");
  };

  return (
    <MainContainer>
      <MainHeader>
        <Title subtitle="Entregas e buscas com motoboy, com o cliente acompanhando ao vivo.">Entregas</Title>
        <MainHeaderButtonsWrapper>
          <TextField
            placeholder="Cliente, endereço ou telefone"
            variant="outlined"
            size="small"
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
          {admin && (
            <Button variant="outlined" color="primary" startIcon={<PeopleOutlineIcon />} onClick={() => setMotoboysAberto(true)}>
              Motoboys
            </Button>
          )}
          <Button variant="contained" color="primary" onClick={() => setModal({ aberto: true, entrega: null })}>
            Nova entrega ou busca
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      <Paper className={classes.mainPaper} variant="outlined">
        {aba === "andamento" && (emRota.length > 0 || daSelecionada) && (
          <div className={classes.mapa}>
            <MapaAoVivo
              altura={320}
              motoboys={motoboysNoMapa}
              destino={daSelecionada && daSelecionada.destLat !== null ? { lat: daSelecionada.destLat, lng: daSelecionada.destLng } : null}
              trajeto={trajeto}
            />
            <div className={classes.sub} style={{ marginTop: 4 }}>
              {emRota.length} em rota. Clique numa linha para ver o destino e o trajeto. Ponto cinza = sem sinal há mais de 2 min.
            </div>
          </div>
        )}

        <Tabs
          value={aba}
          onChange={(e, v) => {
            setAba(v);
            setSelecionada(null);
          }}
          indicatorColor="primary"
          textColor="primary"
        >
          <Tab value="andamento" label="Em andamento" />
          <Tab value="concluidas" label="Encerradas" />
        </Tabs>

        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Nº</TableCell>
              <TableCell>Tipo</TableCell>
              <TableCell>Cliente</TableCell>
              <TableCell>Motoboy</TableCell>
              <TableCell>Situação</TableCell>
              <TableCell align="right">Ações</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {lista.map((e) => {
              const s = SITUACOES[e.status] || SITUACOES.aguardando;
              const encerrada = ["concluida", "cancelada"].includes(e.status);
              return (
                <TableRow
                  key={e.id}
                  hover
                  className={e.id === selecionada ? classes.selecionada : undefined}
                  onClick={() => setSelecionada(e.id === selecionada ? null : e.id)}
                  style={{ cursor: "pointer" }}
                >
                  <TableCell>{e.numero}</TableCell>
                  <TableCell>{e.kind === "busca" ? "Busca" : "Entrega"}</TableCell>
                  <TableCell>
                    {e.customerName}
                    <div className={classes.sub}>{e.address || e.customerPhone || ""}</div>
                  </TableCell>
                  <TableCell>
                    {e.courier ? e.courier.name : "—"}
                    {e.courier && !encerrada && e.status !== "aguardando" && (
                      <div className={classes.sub} style={{ color: e.courier.semSinal ? "#B45309" : undefined }}>
                        {e.courier.semSinal ? "sem sinal · " : ""}posição {haQuanto(e.courier.lastAt)}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <span style={{ color: s.cor, fontWeight: 600, fontSize: 13 }}>{s.rotulo}</span>
                    <div className={classes.sub}>
                      {e.distanciaM !== null && e.distanciaM !== undefined
                        ? `a ${distanciaTexto(e.distanciaM)} do destino`
                        : encerrada
                        ? hora(e.finishedAt)
                        : e.destLat === null
                        ? "sem destino no mapa"
                        : ""}
                    </div>
                  </TableCell>
                  <TableCell align="right" className={classes.acoes} onClick={(ev) => ev.stopPropagation()}>
                    {e.status === "aguardando" && (
                      <Button size="small" variant="contained" color="primary" onClick={() => setConfirmar({ tipo: "iniciar", entrega: e })}>
                        Saiu
                      </Button>
                    )}
                    {e.status === "a_caminho" && (
                      <Button size="small" variant="outlined" color="primary" onClick={() => acao(e, "arriving", null, "Marcado como chegando.")}>
                        Chegando
                      </Button>
                    )}
                    {["a_caminho", "chegando"].includes(e.status) && (
                      <Button size="small" variant="contained" color="primary" style={{ marginLeft: 4 }} onClick={() => setConfirmar({ tipo: "concluir", entrega: e })}>
                        Concluir
                      </Button>
                    )}
                    {!encerrada && (
                      <>
                        <Tooltip title="Copiar link do cliente">
                          <IconButton size="small" aria-label="Copiar link" onClick={() => copiarLink(e)}>
                            <LinkIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Editar">
                          <IconButton size="small" aria-label="Editar" onClick={() => setModal({ aberto: true, entrega: e })}>
                            <EditOutlinedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Cancelar">
                          <IconButton size="small" aria-label="Cancelar" onClick={() => setConfirmar({ tipo: "cancelar", entrega: e })}>
                            <CloseIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </>
                    )}
                    {e.destLat === null && !encerrada && (
                      <Tooltip title="Sem destino no mapa: o cliente não recebe 'chegando' sozinho">
                        <RoomOutlinedIcon fontSize="small" style={{ color: "#B45309", verticalAlign: "middle", marginLeft: 4 }} />
                      </Tooltip>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}

            {carregando && <TableRowSkeleton columns={6} />}
            {!carregando && !lista.length && (
              <EmptyState
                colSpan={6}
                icon={<TwoWheelerOutlinedIcon />}
                title={aba === "andamento" ? "Nenhuma entrega em andamento" : "Nenhuma entrega encerrada"}
                description="Crie uma entrega ou busca, escolha o motoboy e clique em Saiu: o cliente recebe o link para acompanhar no mapa."
              />
            )}
          </TableBody>
        </Table>
      </Paper>

      <DeliveryModal
        open={modal.aberto}
        entrega={modal.entrega}
        onClose={() => setModal({ aberto: false, entrega: null })}
        onSalvo={() => carregar(true)}
      />
      <CouriersModal open={motoboysAberto} onClose={() => setMotoboysAberto(false)} />

      <ConfirmationModal
        title={
          confirmar?.tipo === "iniciar"
            ? "O motoboy saiu?"
            : confirmar?.tipo === "concluir"
            ? "Concluir esta entrega?"
            : "Cancelar esta entrega?"
        }
        open={Boolean(confirmar)}
        onClose={() => setConfirmar(null)}
        onConfirm={() => {
          const e = confirmar.entrega;
          if (confirmar.tipo === "iniciar") acao(e, "start", { avisarCliente: true }, "Entrega a caminho.");
          else if (confirmar.tipo === "concluir") acao(e, "finish", { avisarCliente: true }, "Entrega concluída.");
          else acao(e, "cancel", null, "Entrega cancelada.");
        }}
      >
        {confirmar?.tipo === "iniciar"
          ? "O cliente recebe pelo WhatsApp o link para acompanhar o motoboy no mapa. A posição dele passa a ser registrada a partir de agora."
          : confirmar?.tipo === "concluir"
          ? "O cliente recebe a confirmação e o link para de mostrar a posição do motoboy."
          : "O cliente não é avisado. O link para de mostrar a posição."}
      </ConfirmationModal>
    </MainContainer>
  );
};

export default Deliveries;
