import React, {
  useState,
  useEffect,
  useReducer,
  useCallback,
  useContext,
} from "react";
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
import TextField from "@material-ui/core/TextField";
import InputAdornment from "@material-ui/core/InputAdornment";
import Tooltip from "@material-ui/core/Tooltip";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Switch from "@material-ui/core/Switch";
import SearchIcon from "@material-ui/icons/Search";
import EditIcon from "@material-ui/icons/Edit";
import BlockIcon from "@material-ui/icons/BlockOutlined";
import SwapVertOutlinedIcon from "@material-ui/icons/SwapVertOutlined";
import Inventory2OutlinedIcon from "@material-ui/icons/Inbox";
import CloudDownloadOutlinedIcon from "@material-ui/icons/CloudDownloadOutlined";
import StorefrontOutlinedIcon from "@material-ui/icons/StorefrontOutlined";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import Tag from "../../components/Tag";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import ConfirmationModal from "../../components/ConfirmationModal";
import ProductModal from "../../components/ProductModal";
import StockMovementModal from "../../components/StockMovementModal";
import StockImportModal from "../../components/StockImportModal";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import {
  formatMoney,
  formatQuantity,
  stockLevel,
} from "../../helpers/products";

const reducer = (state, action) => {
  if (action.type === "LOAD") {
    const novos = [];
    action.payload.forEach((p) => {
      const i = state.findIndex((s) => s.id === p.id);
      if (i !== -1) state[i] = p;
      else novos.push(p);
    });
    return [...state, ...novos];
  }

  if (action.type === "UPDATE") {
    const p = action.payload;
    const i = state.findIndex((s) => s.id === p.id);
    if (i !== -1) {
      state[i] = p;
      return [...state];
    }
    return [p, ...state];
  }

  if (action.type === "RESET") return [];

  return state;
};

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1),
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  saldo: {
    fontVariantNumeric: "tabular-nums",
    fontWeight: 600,
  },
  inativo: {
    opacity: 0.5,
  },
  nome: {
    display: "flex",
    alignItems: "center",
    gap: 6,
  },
  sku: {
    fontSize: "0.6875rem",
    color: theme.palette.tintaFraca,
  },
  outraUnidade: {
    fontVariantNumeric: "tabular-nums",
    fontWeight: 600,
    color: theme.palette.tintaSuave,
  },
  semDado: {
    color: theme.palette.tintaFraca,
  },
}));

// A cor do saldo é semântica, não decoração: o atendente lê o estado antes do
// número. Sem saldo é vermelho; no mínimo, laranja.
const CORES = {
  negativo: "#DC2626",
  zerado: "#DC2626",
  baixo: "#F97316",
  ok: "#16A34A",
  servico: "#6B7280",
};

const Products = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  const [products, dispatch] = useReducer(reducer, []);
  const [loading, setLoading] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [searchParam, setSearchParam] = useState("");
  const [belowMin, setBelowMin] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [movimentando, setMovimentando] = useState(null);
  const [desativando, setDesativando] = useState(null);
  const [importando, setImportando] = useState(false);
  const [consultando, setConsultando] = useState(null);

  const fetchProducts = useCallback(async () => {
    try {
      const { data } = await api.get("/products", {
        params: {
          searchParam,
          belowMin: belowMin ? "true" : undefined,
          pageNumber,
        },
      });
      dispatch({ type: "LOAD", payload: data.products });
      setHasMore(data.hasMore);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, [searchParam, belowMin, pageNumber]);

  useEffect(() => {
    dispatch({ type: "RESET" });
    setPageNumber(1);
  }, [searchParam, belowMin]);

  useEffect(() => {
    setLoading(true);
    const t = setTimeout(fetchProducts, 500);
    return () => clearTimeout(t);
  }, [searchParam, belowMin, pageNumber, fetchProducts]);

  const recarregar = async () => {
    dispatch({ type: "RESET" });
    setPageNumber(1);
    await fetchProducts();
  };

  const handleScroll = (e) => {
    if (!hasMore || loading) return;
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollHeight - (scrollTop + 100) < clientHeight) {
      setPageNumber((p) => p + 1);
    }
  };

  const desativar = async (product) => {
    try {
      await api.delete(`/products/${product.id}`);
      toast.success("Produto desativado. O histórico dele continua.");
      await recarregar();
    } catch (err) {
      toastError(err);
    }
    setDesativando(null);
  };

  const abrir = (id = null) => {
    setSelectedId(id);
    setModalOpen(true);
  };

  /*
   * "Tem em outra unidade?" para um produto só.
   *
   * A resposta é dita por extenso no toast, com o nome da unidade, em vez de só
   * atualizar o número na linha: quem clicou está com o cliente esperando e
   * precisa da frase, não de ir procurar o que mudou na tela.
   */
  const consultarOutrasUnidades = async (product) => {
    setConsultando(product.id);
    try {
      const { data } = await api.post(`/products/${product.id}/other-units`);

      if (data.motivo === "sem_integracao") {
        toast.warn(
          "Conecte o Minha Loja Conectada em 'Alimentar estoque' para consultar as outras unidades."
        );
      } else if (data.motivo === "nao_encontrado") {
        toast.warn("Este código não existe no Minha Loja Conectada.");
      } else if (data.motivo === "falhou") {
        toast.error(
          "Não consegui falar com o Minha Loja Conectada agora. O número ao lado é o da última consulta."
        );
      } else if (data.outras > 0) {
        const onde = data.detalhe?.length
          ? data.detalhe
              .map((u) => `${formatQuantity(u.quantidade)} na ${u.unidade}`)
              .join(", ")
          : `${formatQuantity(data.outras)} em outra unidade`;
        toast.success(`Aqui: ${formatQuantity(data.local)}. Fora: ${onde}.`);
      } else {
        toast.info(
          `Aqui: ${formatQuantity(data.local)}. Nenhuma outra unidade tem esta peça.`
        );
      }

      await recarregar();
    } catch (err) {
      toastError(err);
    } finally {
      setConsultando(null);
    }
  };

  return (
    <MainContainer>
      <ProductModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setSelectedId(null);
        }}
        productId={selectedId}
        onSaved={recarregar}
      />

      <StockMovementModal
        open={Boolean(movimentando)}
        product={movimentando}
        onClose={() => setMovimentando(null)}
        onMoved={recarregar}
      />

      <StockImportModal
        open={importando}
        onClose={() => setImportando(false)}
        onImported={recarregar}
      />

      <ConfirmationModal
        title={
          desativando ? `Desativar "${desativando.name}"?` : ""
        }
        open={Boolean(desativando)}
        onClose={() => setDesativando(null)}
        onConfirm={() => desativar(desativando)}
      >
        Ele some do catálogo e do orçamento, mas continua aparecendo nas O.S. e
        nos movimentos antigos. Nada é apagado.
      </ConfirmationModal>

      <MainHeader>
        <Title subtitle="Peças e serviços da sua loja, com saldo e histórico de movimentação.">
          Estoque
        </Title>
        <MainHeaderButtonsWrapper>
          <TextField
            variant="outlined"
            size="small"
            style={{ minWidth: 260 }}
            placeholder="Buscar por nome, código ou categoria..."
            type="search"
            value={searchParam}
            onChange={(e) => setSearchParam(e.target.value)}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" color="disabled" />
                </InputAdornment>
              ),
            }}
          />
          <Tooltip title="Só o que está no mínimo ou abaixo dele">
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={belowMin}
                  onChange={(e) => setBelowMin(e.target.checked)}
                  color="primary"
                />
              }
              label="Repor"
            />
          </Tooltip>
          {/*
            Secundária: outlined COM ícone, ao lado da única primária da tela.
            Só admin — alimentar de fora muda o saldo do catálogo inteiro de
            uma vez, mesma régua de desativar produto.
          */}
          {user.profile === "admin" && (
            <Button
              variant="outlined"
              color="primary"
              startIcon={<CloudDownloadOutlinedIcon />}
              onClick={() => setImportando(true)}
            >
              Alimentar estoque
            </Button>
          )}
          <Button variant="contained" color="primary" onClick={() => abrir(null)}>
            Novo produto
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      <Paper
        className={classes.mainPaper}
        variant="outlined"
        onScroll={handleScroll}
      >
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Produto</TableCell>
              <TableCell>Categoria</TableCell>
              <TableCell align="right">Custo</TableCell>
              <TableCell align="right">Venda</TableCell>
              {/*
                Duas colunas, e não uma soma: o cliente que vem buscar encontra
                o que está nesta unidade. O rótulo diz isso em vez de deixar
                "Saldo" ambíguo agora que existe mais de um número.
              */}
              <TableCell align="right">Nesta unidade</TableCell>
              <TableCell align="right">Outras unidades</TableCell>
              <TableCell align="center">Ações</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {products.map((product) => {
              const nivel = stockLevel(product);
              return (
                <TableRow
                  key={product.id}
                  className={product.active ? undefined : classes.inativo}
                >
                  <TableCell>
                    <div className={classes.nome}>
                      {product.name}
                      {product.type === "servico" && (
                        <Tag color="#6B7280">Serviço</Tag>
                      )}
                      {!product.active && <Tag color="#DC2626">Inativo</Tag>}
                    </div>
                    {product.sku && (
                      <div className={classes.sku}>{product.sku}</div>
                    )}
                  </TableCell>
                  <TableCell>{product.category || "—"}</TableCell>
                  <TableCell align="right">
                    {formatMoney(product.costPrice)}
                  </TableCell>
                  <TableCell align="right">
                    {formatMoney(product.salePrice)}
                  </TableCell>
                  <TableCell align="right">
                    {product.type === "servico" ? (
                      "—"
                    ) : (
                      <span
                        className={classes.saldo}
                        style={{ color: CORES[nivel] }}
                        title={
                          nivel === "negativo"
                            ? "Saldo negativo: saiu peça que não tinha entrada registrada"
                            : nivel === "baixo"
                            ? "No estoque mínimo ou abaixo"
                            : undefined
                        }
                      >
                        {formatQuantity(product.stock)} {product.unit}
                      </span>
                    )}
                  </TableCell>
                  {/*
                    Coluna própria, nunca somada à de cima: o que está aqui é o
                    que o cliente encontra ao vir buscar.

                    Travessão quando `stockOtherUnits` é NULO — nunca
                    consultado — e não "0". Zero afirmaria que nenhuma outra
                    unidade tem a peça, e essa afirmação só pode ser feita
                    depois de perguntar. O job das 3h preenche o catálogo
                    inteiro; até lá, o travessão é a verdade.
                  */}
                  <TableCell align="right">
                    {product.type === "servico" ||
                    product.stockOtherUnits === null ||
                    product.stockOtherUnits === undefined ? (
                      <span className={classes.semDado}>—</span>
                    ) : (
                      <Tooltip
                        title={
                          product.stockOtherUnitsAt
                            ? `Consultado em ${new Date(
                                product.stockOtherUnitsAt
                              ).toLocaleString("pt-BR")}`
                            : ""
                        }
                      >
                        <span className={classes.outraUnidade}>
                          {formatQuantity(product.stockOtherUnits)}{" "}
                          {product.unit}
                        </span>
                      </Tooltip>
                    )}
                  </TableCell>
                  <TableCell align="center">
                    {product.type !== "servico" && (
                      <Tooltip title="Movimentar estoque">
                        <IconButton
                          size="small"
                          aria-label={`Movimentar estoque de ${product.name}`}
                          onClick={() => setMovimentando(product)}
                        >
                          <SwapVertOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                    {/*
                      Uma chamada ao Minha Loja Conectada, para ESTE produto.
                      Não é varredura de propósito: a API deles aceita 60
                      chamadas por minuto e o saldo por unidade só existe no
                      endpoint de detalhe, um produto por vez.
                    */}
                    {product.type !== "servico" && product.sku && (
                      <Tooltip title="Consultar as outras unidades agora">
                        <IconButton
                          size="small"
                          aria-label={`Consultar outras unidades de ${product.name}`}
                          disabled={consultando === product.id}
                          onClick={() => consultarOutrasUnidades(product)}
                        >
                          <StorefrontOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                    <Tooltip title="Editar">
                      <IconButton
                        size="small"
                        aria-label={`Editar ${product.name}`}
                        onClick={() => abrir(product.id)}
                      >
                        <EditIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    {user.profile === "admin" && product.active && (
                      <Tooltip title="Desativar">
                        <IconButton
                          size="small"
                          aria-label={`Desativar ${product.name}`}
                          onClick={() => setDesativando(product)}
                        >
                          <BlockIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}

            {loading && <TableRowSkeleton columns={7} />}

            {!loading && !products.length && (
              <EmptyState
                colSpan={7}
                icon={<Inventory2OutlinedIcon />}
                title={
                  searchParam || belowMin
                    ? "Nada encontrado"
                    : "Nenhum produto cadastrado"
                }
                description={
                  searchParam
                    ? "Tente outro termo de busca."
                    : belowMin
                    ? "Nenhum produto está no estoque mínimo — nada a repor."
                    : "Cadastre suas peças para controlar saldo e usá-las no orçamento da O.S."
                }
              />
            )}
          </TableBody>
        </Table>
      </Paper>
    </MainContainer>
  );
};

export default Products;
