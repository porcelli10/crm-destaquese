import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Paper from "@material-ui/core/Paper";
import Button from "@material-ui/core/Button";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import Tabs from "@material-ui/core/Tabs";
import Tab from "@material-ui/core/Tab";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import Chip from "@material-ui/core/Chip";
import TextField from "@material-ui/core/TextField";
import InputAdornment from "@material-ui/core/InputAdornment";
import SearchIcon from "@material-ui/icons/Search";
import EditIcon from "@material-ui/icons/Edit";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import CropFreeIcon from "@material-ui/icons/CropFree";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import ConfirmationModal from "../../components/ConfirmationModal";
import RouletteModal from "../../components/RouletteModal";
import RouletteQrModal from "../../components/RouletteQrModal";

import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1),
    overflowY: "scroll",
    ...theme.scrollbarStyles,
  },
  barraDeBusca: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "center",
    padding: theme.spacing(1),
  },
  codigo: {
    fontFamily: "monospace",
    fontWeight: 700,
    letterSpacing: 1,
  },
}));

const formatarTelefone = (n) => {
  const d = String(n || "").replace(/[^0-9]/g, "");
  if (d.length === 13) return `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12) return `(${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  return n;
};

const Roulettes = () => {
  const classes = useStyles();

  const [aba, setAba] = useState("campanhas");

  const [roletas, setRoletas] = useState([]);
  const [carregando, setCarregando] = useState(true);

  const [modalAberto, setModalAberto] = useState(false);
  const [emEdicao, setEmEdicao] = useState(null);
  const [qrDe, setQrDe] = useState(null);
  const [aExcluir, setAExcluir] = useState(null);

  const [giros, setGiros] = useState([]);
  const [buscaDeGiros, setBuscaDeGiros] = useState("");
  const [carregandoGiros, setCarregandoGiros] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const { data } = await api.get("/roulettes");
      setRoletas(data);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const carregarGiros = useCallback(async (termo) => {
    setCarregandoGiros(true);
    try {
      const { data } = await api.get("/roulettes/spins", {
        params: { searchParam: termo || undefined },
      });
      setGiros(data.spins || []);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregandoGiros(false);
    }
  }, []);

  useEffect(() => {
    if (aba !== "cupons") return;

    // Meio segundo de espera sobre o TEXTO digitado. Sem ele, cada letra do
    // código do cupom seria uma consulta ao servidor.
    const t = setTimeout(() => carregarGiros(buscaDeGiros), 500);
    return () => clearTimeout(t);
  }, [aba, buscaDeGiros, carregarGiros]);

  const excluir = useCallback(async () => {
    if (!aExcluir) return;
    try {
      await api.delete(`/roulettes/${aExcluir.id}`);
      toast.success("Roleta removida. Os cupons já entregues continuam valendo.");
      carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setAExcluir(null);
    }
  }, [aExcluir, carregar]);

  const resgatar = useCallback(
    async (codigo) => {
      try {
        const { data } = await api.post(
          `/roulettes/coupons/${codigo}/redeem`
        );
        toast.success(`Entregue: ${data.prizeLabel}`);
        carregarGiros(buscaDeGiros);
      } catch (err) {
        toastError(err);
      }
    },
    [buscaDeGiros, carregarGiros]
  );

  return (
    <MainContainer>
      <ConfirmationModal
        title={aExcluir ? `Excluir "${aExcluir.name}"?` : ""}
        open={!!aExcluir}
        onClose={() => setAExcluir(null)}
        onConfirm={excluir}
      >
        {/*
          O QR impresso é o que se perde, e é o que dói: um cartaz na parede
          deixa de funcionar no instante em que a campanha some. Por isso o
          aviso fala dele, e não do registro no banco.
        */}
        Os QR codes já impressos param de funcionar. Os cupons entregues
        continuam valendo e os leads seguem no funil. Para pausar sem quebrar os
        cartazes, desative a roleta em vez de excluir.
      </ConfirmationModal>

      <RouletteModal
        open={modalAberto}
        rouletteId={emEdicao}
        onClose={() => {
          setModalAberto(false);
          setEmEdicao(null);
        }}
        onSaved={carregar}
      />

      <RouletteQrModal
        open={!!qrDe}
        roulette={qrDe}
        onClose={() => setQrDe(null)}
      />

      <MainHeader>
        <Title subtitle="Cadastro do cliente e sorteio pelo QR code do balcão. O lead entra no funil.">
          Roleta premiada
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
            Nova roleta
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      <Paper className={classes.mainPaper} variant="outlined">
        <Tabs
          value={aba}
          onChange={(_, v) => setAba(v)}
          indicatorColor="primary"
          textColor="primary"
        >
          <Tab label="Campanhas" value="campanhas" />
          <Tab label="Cupons" value="cupons" />
        </Tabs>

        {aba === "campanhas" ? (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Campanha</TableCell>
                <TableCell>Coluna do funil</TableCell>
                <TableCell align="center">Fatias</TableCell>
                <TableCell align="center">Situação</TableCell>
                <TableCell align="center">Ações</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {carregando ? (
                <TableRowSkeleton columns={5} />
              ) : roletas.length === 0 ? (
                <EmptyState
                  colSpan={5}
                  title="Nenhuma roleta ainda"
                  description="Crie uma campanha, imprima o QR code e cole no balcão. Quem girar vira lead no funil."
                />
              ) : (
                roletas.map((r) => (
                  <TableRow key={r.id} hover>
                    <TableCell>{r.name}</TableCell>
                    <TableCell>
                      {r.tag ? (
                        <Chip size="small" label={r.tag.name} />
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell align="center">
                      {(r.prizes || []).length}
                    </TableCell>
                    <TableCell align="center">
                      <Chip
                        size="small"
                        label={r.active ? "Ativa" : "Desativada"}
                        color={r.active ? "primary" : "default"}
                        variant={r.active ? "default" : "outlined"}
                      />
                    </TableCell>
                    <TableCell align="center">
                      <Tooltip title="QR code para imprimir" arrow>
                        <IconButton
                          size="small"
                          aria-label="QR code para imprimir"
                          onClick={() => setQrDe(r)}
                        >
                          <CropFreeIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Editar" arrow>
                        <IconButton
                          size="small"
                          aria-label="Editar roleta"
                          onClick={() => {
                            setEmEdicao(r.id);
                            setModalAberto(true);
                          }}
                        >
                          <EditIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Excluir" arrow>
                        <IconButton
                          size="small"
                          aria-label="Excluir roleta"
                          onClick={() => setAExcluir(r)}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        ) : (
          <>
            <div className={classes.barraDeBusca}>
              <TextField
                placeholder="Código do cupom, nome ou telefone"
                variant="outlined"
                size="small"
                fullWidth
                value={buscaDeGiros}
                onChange={(e) => setBuscaDeGiros(e.target.value)}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" color="disabled" />
                    </InputAdornment>
                  ),
                }}
              />
            </div>

            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Cupom</TableCell>
                  <TableCell>Prêmio</TableCell>
                  <TableCell>Quem girou</TableCell>
                  <TableCell>Campanha</TableCell>
                  <TableCell>Gerado em</TableCell>
                  <TableCell align="center">Situação</TableCell>
                  <TableCell align="center">Ação</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {carregandoGiros ? (
                  <TableRowSkeleton columns={7} />
                ) : giros.length === 0 ? (
                  <EmptyState
                    colSpan={7}
                    title={
                      buscaDeGiros
                        ? "Nenhum cupom com esse código"
                        : "Nenhum giro ainda"
                    }
                    description={
                      buscaDeGiros
                        ? "Confira o código com o cliente. Maiúscula, hífen e espaço não importam."
                        : "Assim que alguém girar a roleta, o cupom aparece aqui para você validar no balcão."
                    }
                  />
                ) : (
                  giros.map((g) => {
                    const vencido =
                      g.expiresAt && new Date(g.expiresAt) < new Date();

                    return (
                      <TableRow key={g.id} hover>
                        <TableCell className={classes.codigo}>
                          {/* Sem cupom = a fatia "não foi dessa vez". Não há o
                              que resgatar, e um código ali faria o cliente vir
                              ao balcão trocar o nada. */}
                          {g.couponCode || "—"}
                        </TableCell>
                        <TableCell>{g.prizeLabel}</TableCell>
                        <TableCell>
                          {g.name}
                          <div style={{ fontSize: "0.75rem", opacity: 0.7 }}>
                            {formatarTelefone(g.phone)}
                          </div>
                        </TableCell>
                        <TableCell>{g.roulette?.name || "—"}</TableCell>
                        <TableCell>
                          {g.createdAt
                            ? new Date(g.createdAt).toLocaleString("pt-BR", {
                                day: "2-digit",
                                month: "2-digit",
                                year: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "—"}
                        </TableCell>
                        <TableCell align="center">
                          {g.status === "resgatado" ? (
                            <Chip size="small" label="Resgatado" />
                          ) : vencido ? (
                            <Chip size="small" label="Vencido" variant="outlined" />
                          ) : g.couponCode ? (
                            <Chip
                              size="small"
                              label="Pendente"
                              color="primary"
                              variant="outlined"
                            />
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell align="center">
                          {g.couponCode &&
                            g.status !== "resgatado" &&
                            !vencido && (
                              <Button
                                size="small"
                                variant="outlined"
                                color="primary"
                                onClick={() => resgatar(g.couponCode)}
                              >
                                Entregar
                              </Button>
                            )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </>
        )}
      </Paper>
    </MainContainer>
  );
};

export default Roulettes;
