import React, { useState, useEffect, useReducer, useContext, useCallback } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Paper from "@material-ui/core/Paper";
import Button from "@material-ui/core/Button";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import IconButton from "@material-ui/core/IconButton";
import SearchIcon from "@material-ui/icons/Search";
import TextField from "@material-ui/core/TextField";
import InputAdornment from "@material-ui/core/InputAdornment";
import CheckCircleIcon from '@material-ui/icons/CheckCircle';

import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import EditIcon from "@material-ui/icons/Edit";

import Tooltip from "@material-ui/core/Tooltip";
import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import Title from "../../components/Title";
import SearchOutlinedIcon from "@material-ui/icons/SearchOutlined";
import FlashOnOutlinedIcon from "@material-ui/icons/FlashOnOutlined";
import EmptyState from "../../components/EmptyState";

import api from "../../services/api";
import { i18n } from "../../translate/i18n";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import QuickMessageDialog from "../../components/QuickMessageDialog";
import QuickMessageCategoriesDialog from "../../components/QuickMessageCategoriesDialog";
import Chip from "@material-ui/core/Chip";
import CategoryOutlinedIcon from "@material-ui/icons/CategoryOutlined";
import ConfirmationModal from "../../components/ConfirmationModal";
import toastError from "../../errors/toastError";
import { Grid } from "@material-ui/core";
import { isArray } from "lodash";
import { SocketContext } from "../../context/Socket/SocketContext";
import { AuthContext } from "../../context/Auth/AuthContext";


const reducer = (state, action) => {
  if (action.type === "LOAD_QUICKMESSAGES") {
    //console.log("aqui");
    //console.log(action);
    //console.log(action.payload);
    const quickmessages = action.payload;
    const newQuickmessages = [];
    //console.log(newQuickmessages);

    if (isArray(quickmessages)) {
      quickmessages.forEach((quickemessage) => {
        const quickemessageIndex = state.findIndex(
          (u) => u.id === quickemessage.id
        );
        if (quickemessageIndex !== -1) {
          state[quickemessageIndex] = quickemessage;
        } else {
          newQuickmessages.push(quickemessage);
        }
      });
    }

    return [...state, ...newQuickmessages];
  }

  if (action.type === "UPDATE_QUICKMESSAGES") {
    const quickemessage = action.payload;
    const quickemessageIndex = state.findIndex((u) => u.id === quickemessage.id);

    if (quickemessageIndex !== -1) {
      state[quickemessageIndex] = quickemessage;
      return [...state];
    } else {
      return [quickemessage, ...state];
    }
  }

  if (action.type === "DELETE_QUICKMESSAGE") {
    const quickemessageId = action.payload;

    const quickemessageIndex = state.findIndex((u) => u.id === quickemessageId);
    if (quickemessageIndex !== -1) {
      state.splice(quickemessageIndex, 1);
    }
    return [...state];
  }

  if (action.type === "RESET") {
    return [];
  }
};

const useStyles = makeStyles((theme) => ({
  filtros: {
    display: "flex",
    flexWrap: "wrap",
    gap: 6,
    padding: theme.spacing(0.5, 0.5, 1.5),
  },
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1),
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
}));

const Quickemessages = () => {
  const classes = useStyles();

  const [loading, setLoading] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [selectedQuickemessage, setSelectedQuickemessage] = useState(null);
  const [deletingQuickemessage, setDeletingQuickemessage] = useState(null);
  const [quickemessageModalOpen, setQuickMessageDialogOpen] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [searchParam, setSearchParam] = useState("");
  // Filtro por categoria: "" = todas, "none" = sem categoria, ou o id.
  const [categoria, setCategoria] = useState("");
  const [categorias, setCategorias] = useState([]);
  const [semCategoria, setSemCategoria] = useState(0);
  const [categoriasOpen, setCategoriasOpen] = useState(false);
  const [quickemessages, dispatch] = useReducer(reducer, []);
  const { user } = useContext(AuthContext);
  const { profile } = user;

  const socketManager = useContext(SocketContext);

  const carregarCategorias = useCallback(async () => {
    try {
      const { data } = await api.get("/quick-message-categories");
      setCategorias(data.categorias || []);
      setSemCategoria(data.semCategoria || 0);
    } catch (err) {
      toastError(err);
    }
  }, []);

  useEffect(() => {
    carregarCategorias();
  }, [carregarCategorias]);

  useEffect(() => {
    dispatch({ type: "RESET" });
    setPageNumber(1);
  }, [searchParam, categoria]);

  useEffect(() => {
    setLoading(true);
    const delayDebounceFn = setTimeout(() => {
      fetchQuickemessages();
    }, 500);
    return () => clearTimeout(delayDebounceFn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParam, pageNumber, categoria]);

  useEffect(() => {
    const companyId = user.companyId;
    const socket = socketManager.getSocket(companyId);

    // O backend emite `company-<id>-quickmessage`; esta tela escutava
    // `company<id>-quickemessage` — hífen a menos e um "e" a mais —, então o
    // tempo real nunca chegou aqui. Não incomodava enquanto cada um só via as
    // próprias; agora que a lista é da equipe, é por este evento que a
    // resposta criada por um colega aparece sem F5.
    socket.on(`company-${companyId}-quickmessage`, (data) => {
      if (data.action === "update" || data.action === "create") {
        dispatch({ type: "UPDATE_QUICKMESSAGES", payload: data.record });
      }
      if (data.action === "delete") {
        dispatch({ type: "DELETE_QUICKMESSAGE", payload: +data.id });
      }
    });
    // Categoria criada, renomeada ou apagada por outra pessoa.
    socket.on(`company-${companyId}-quickmessageCategory`, () => {
      carregarCategorias();
    });
    return () => {
      socket.disconnect();
    };
  }, [socketManager, user.companyId, carregarCategorias]);

  const fetchQuickemessages = async () => {
    try {
      // Sem `userId`: a lista é a da EMPRESA. A empresa sai do token no
      // servidor, então não há o que mandar daqui.
      const { data } = await api.get("/quick-messages", {
        params: { searchParam, pageNumber, categoryId: categoria || undefined },
      });

      dispatch({ type: "LOAD_QUICKMESSAGES", payload: data.records });
      setHasMore(data.hasMore);
      setLoading(false);
    } catch (err) {
      toastError(err);
    }
  };

  const handleOpenQuickMessageDialog = () => {
    setSelectedQuickemessage(null);
    setQuickMessageDialogOpen(true);
  };

  const handleCloseQuickMessageDialog = () => {
    setSelectedQuickemessage(null);
    setQuickMessageDialogOpen(false);
    //window.location.reload();
    // A lista recomeça: a resposta pode ter trocado de categoria e sair (ou
    // entrar) no filtro que está na tela.
    dispatch({ type: "RESET" });
    setPageNumber(1);
    fetchQuickemessages();
    carregarCategorias();
  };

  const handleSearch = (event) => {
    setSearchParam(event.target.value.toLowerCase());
  };

  const handleEditQuickemessage = (quickemessage) => {
    //console.log(quickemessage);
    setSelectedQuickemessage(quickemessage);
    setQuickMessageDialogOpen(true);
  };

  const handleDeleteQuickemessage = async (quickemessageId) => {
    try {
      await api.delete(`/quick-messages/${quickemessageId}`);
      toast.success(i18n.t("quickemessages.toasts.deleted"));
    } catch (err) {
      toastError(err);
    }
    setDeletingQuickemessage(null);
    setSearchParam("");
    setPageNumber(1);
    fetchQuickemessages();
    dispatch({ type: "RESET" });

  };

  const loadMore = () => {
    setPageNumber((prevState) => prevState + 1);
  };

  const handleScroll = (e) => {
    if (!hasMore || loading) return;
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollHeight - (scrollTop + 100) < clientHeight) {
      loadMore();
    }
  };

  return (
    <MainContainer>
      <ConfirmationModal
        title={deletingQuickemessage && `${i18n.t("quickMessages.confirmationModal.deleteTitle")} ${deletingQuickemessage.shortcode}?`}
        open={confirmModalOpen}
        onClose={setConfirmModalOpen}
        onConfirm={() => handleDeleteQuickemessage(deletingQuickemessage.id)}
      >
        {i18n.t("quickMessages.confirmationModal.deleteMessage")}
      </ConfirmationModal>
      <QuickMessageCategoriesDialog
        open={categoriasOpen}
        onClose={() => setCategoriasOpen(false)}
        onChanged={() => {
          carregarCategorias();
          // A categoria filtrada pode ter sido apagada.
          if (categoria && categoria !== "none") setCategoria("");
          dispatch({ type: "RESET" });
          setPageNumber(1);
          fetchQuickemessages();
        }}
      />
      <QuickMessageDialog
        resetPagination={() => {
          setPageNumber(1);
          fetchQuickemessages();
        }}
        open={quickemessageModalOpen}
        onClose={handleCloseQuickMessageDialog}
        aria-labelledby="form-dialog-title"
        quickemessageId={selectedQuickemessage && selectedQuickemessage.id}
      />
      <MainHeader>
        <Grid style={{ width: "99.6%" }} container>
          <Grid xs={12} md={6} item>
            <Title>{i18n.t("quickMessages.title")}</Title>
          </Grid>
          <Grid xs={12} md={6} item>
            <Grid spacing={1} container justifyContent="flex-end">
              {profile === "admin" && (
                <Grid xs={12} sm={4} item>
                  <Button
                    fullWidth
                    variant="outlined"
                    color="primary"
                    startIcon={<CategoryOutlinedIcon />}
                    onClick={() => setCategoriasOpen(true)}
                  >
                    Categorias
                  </Button>
                </Grid>
              )}
              <Grid xs={6} sm={4} item>
                <TextField
                  fullWidth
                  variant="outlined"
                  size="small"
                  placeholder={i18n.t("quickMessages.searchPlaceholder")}
                  type="search"
                  value={searchParam}
                  onChange={handleSearch}
                  InputProps={{
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon fontSize="small" color="disabled" />
                      </InputAdornment>
                    ),
                  }}
                />
              </Grid>
              <Grid xs={6} sm={4} item>
                <Button
                  fullWidth
                  variant="contained"
                  onClick={handleOpenQuickMessageDialog}
                  color="primary"
                >
                  {i18n.t("quickMessages.buttons.add")}
                </Button>
              </Grid>
            </Grid>
          </Grid>
        </Grid>
      </MainHeader>
      <Paper
        className={classes.mainPaper}
        variant="outlined"
        onScroll={handleScroll}
      >
        {/* Filtro por categoria. Só aparece quando a empresa tem alguma. */}
        {categorias.length > 0 && (
          <div className={classes.filtros}>
            <Chip
              label="Todas"
              size="small"
              clickable
              color={categoria === "" ? "primary" : "default"}
              variant={categoria === "" ? "default" : "outlined"}
              onClick={() => setCategoria("")}
            />
            {categorias.map((c) => (
              <Chip
                key={c.id}
                label={`${c.name} (${c.total})`}
                size="small"
                clickable
                color={categoria === String(c.id) ? "primary" : "default"}
                variant={categoria === String(c.id) ? "default" : "outlined"}
                onClick={() => setCategoria(String(c.id))}
              />
            ))}
            {semCategoria > 0 && (
              <Chip
                label={`Sem categoria (${semCategoria})`}
                size="small"
                clickable
                color={categoria === "none" ? "primary" : "default"}
                variant={categoria === "none" ? "default" : "outlined"}
                onClick={() => setCategoria("none")}
              />
            )}
          </div>
        )}
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell align="center">
                {i18n.t("quickMessages.table.shortcode")}
              </TableCell>

              <TableCell align="center">Categoria</TableCell>
              <TableCell align="center">
                {i18n.t("quickMessages.table.mediaName")}
              </TableCell>
              <TableCell align="center">
                {i18n.t("quickMessages.table.createdBy")}
              </TableCell>
              <TableCell align="center">
                {i18n.t("quickMessages.table.actions")}
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            <>
              {quickemessages.map((quickemessage) => (
                <TableRow key={quickemessage.id} hover>
                  <TableCell align="center">{quickemessage.shortcode}</TableCell>
                  <TableCell align="center">{quickemessage.category?.name ?? "—"}</TableCell>

                  <TableCell align="center">
                    {quickemessage.mediaName ?? i18n.t("quickMessages.noAttachment")}
                  </TableCell>
                  {/*
                    Autoria, não dono: qualquer um da equipe edita. Ela existe
                    para saber a quem perguntar antes de mexer na frase de um
                    colega — e para resolver os atalhos repetidos que a lista
                    separada por usuário produziu. Travessão quando o autor não
                    veio: inventar um nome seria pior do que admitir que não se
                    sabe.
                  */}
                  <TableCell align="center">
                    {quickemessage.user?.name ?? "—"}
                  </TableCell>
                  <TableCell align="center">
                    <Tooltip title="Editar mensagem rápida">
                      <IconButton
                        size="small"
                        aria-label={`Editar ${quickemessage.shortcode}`}
                        onClick={() => handleEditQuickemessage(quickemessage)}
                      >
                        <EditIcon />
                      </IconButton>
                    </Tooltip>

                    <Tooltip title="Excluir mensagem rápida">
                      <IconButton
                        size="small"
                        aria-label={`Excluir ${quickemessage.shortcode}`}
                        onClick={(e) => {
                          setConfirmModalOpen(true);
                          setDeletingQuickemessage(quickemessage);
                        }}
                      >
                        <DeleteOutlineIcon />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
              {/* 5 colunas desde que ganhou "Categoria". */}
              {loading && <TableRowSkeleton columns={5} />}
              {!loading && quickemessages.length === 0 && (
                <EmptyState
                  colSpan={5}
                  icon={searchParam ? <SearchOutlinedIcon /> : <FlashOnOutlinedIcon />}
                  title={
                    searchParam
                      ? "Nenhuma mensagem rápida encontrada"
                      : "Nenhuma mensagem rápida ainda"
                  }
                  description={
                    searchParam
                      ? "Confira a grafia do atalho."
                      : "Crie respostas prontas e chame cada uma pelo atalho durante o atendimento."
                  }
                  action={
                    !searchParam && (
                      <Button
                        variant="contained"
                        color="primary"
                        onClick={handleOpenQuickMessageDialog}
                      >
                        {i18n.t("quickMessages.buttons.add")}
                      </Button>
                    )
                  }
                />
              )}
            </>
          </TableBody>
        </Table>
      </Paper>
    </MainContainer>
  );
};

export default Quickemessages;