import React, {
  useRef,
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
import Checkbox from "@material-ui/core/Checkbox";
import Typography from "@material-ui/core/Typography";
import TablePagination from "@material-ui/core/TablePagination";
import SearchIcon from "@material-ui/icons/Search";
import EditIcon from "@material-ui/icons/Edit";
import BlockIcon from "@material-ui/icons/BlockOutlined";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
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
  /*
   * A lista é SUBSTITUÍDA, não acumulada: a tela pagina de verdade desde
   * 2026-08-19, e cada página é o conteúdo inteiro da tabela. Acumular era o
   * que o rolar infinito precisava — mantê-lo aqui faria a página 2 aparecer
   * embaixo da 1, com o rodapé dizendo "21–40 de 5.059" sobre 40 linhas.
   */
  if (action.type === "SET") return [...action.payload];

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
  // Faixa de seleção: só existe quando há algo selecionado, e some junto.
  selecao: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(2),
    padding: theme.spacing(0.5, 1),
    marginBottom: theme.spacing(0.5),
    borderRadius: 4,
    background: theme.palette.superficie2,
  },
  contagem: {
    fontWeight: 600,
    flex: 1,
  },
  perigo: {
    color: "#DC2626",
  },
}));

/*
 * Itens por página. O primeiro é o padrão, e é o mesmo 20 que a tela sempre
 * carregou de uma vez.
 *
 * O teto de 100 é o do servidor (`PAGINA_MAXIMA` em `ProductServices`);
 * oferecer mais aqui só produziria uma tela dizendo "200 por página" e
 * mostrando 100. Nada disto tem relação com a API de consulta do agente de IA,
 * que tem o próprio limite.
 */
const OPCOES_POR_PAGINA = [20, 50, 100];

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
  // Total que bate no filtro — é dele que sai o "1–20 de 5.059" do rodapé.
  const [count, setCount] = useState(0);
  const [porPagina, setPorPagina] = useState(OPCOES_POR_PAGINA[0]);
  const paperRef = useRef(null);
  // `busca` é o que está digitado; `searchParam` é o que já virou consulta.
  const [busca, setBusca] = useState("");
  const [searchParam, setSearchParam] = useState("");
  const [belowMin, setBelowMin] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [movimentando, setMovimentando] = useState(null);
  const [desativando, setDesativando] = useState(null);
  const [importando, setImportando] = useState(false);
  const [consultando, setConsultando] = useState(null);
  // Os produtos que a confirmação de exclusão está tratando. Vazio = fechada.
  const [excluindo, setExcluindo] = useState([]);
  const [selecionados, setSelecionados] = useState([]);

  // Excluir e desativar seguem a mesma régua: some para a equipe toda.
  const podeExcluir = user.profile === "admin";
  const colunas = podeExcluir ? 8 : 7;

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/products", {
        params: {
          searchParam,
          belowMin: belowMin ? "true" : undefined,
          pageNumber,
          pageSize: porPagina,
        },
      });
      dispatch({ type: "SET", payload: data.products });
      setCount(data.count);

      /*
       * Página que ficou além do fim — o caso de excluir os últimos itens da
       * última página. Sem isto a tela mostra vazio com 5.000 produtos atrás,
       * e o vazio lê como "sumiu tudo".
       */
      if (!data.products.length && data.count > 0 && pageNumber > 1) {
        setPageNumber((p) => Math.max(1, p - 1));
      }
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, [searchParam, belowMin, pageNumber, porPagina]);

  /*
   * O que se digita só vira busca depois de 500ms parado. O debounce é do
   * TEXTO, não do carregamento: com ele no fetch, trocar de página também
   * esperaria meio segundo — e clicar em "próxima" e ver a tabela parada é o
   * que faz a pessoa clicar de novo.
   */
  useEffect(() => {
    const t = setTimeout(() => setSearchParam(busca), 500);
    return () => clearTimeout(t);
  }, [busca]);

  useEffect(() => {
    setPageNumber(1);
    /*
     * A seleção morre com o filtro. Ela é feita olhando a lista na tela; ficar
     * viva por trás de outra busca é o caminho para excluir o que não se está
     * vendo — e exclusão aqui não tem volta. Vale igual ao trocar de página.
     */
    setSelecionados([]);
  }, [searchParam, belowMin, porPagina]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  // Depois de excluir ou movimentar, recarrega a página ATUAL — voltar para a
  // primeira faria quem está na página 12 perder o lugar a cada ação.
  const recarregar = async () => {
    await fetchProducts();
  };

  const irParaPagina = (pagina) => {
    setPageNumber(pagina);
    setSelecionados([]);
    // Sem isto a página nova começa na altura em que a anterior estava.
    if (paperRef.current) paperRef.current.scrollTop = 0;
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

  const alternarSelecao = (id) => {
    setSelecionados((atuais) =>
      atuais.includes(id) ? atuais.filter((i) => i !== id) : [...atuais, id]
    );
  };

  const todosSelecionados =
    products.length > 0 && selecionados.length === products.length;

  const alternarTodos = () => {
    setSelecionados(todosSelecionados ? [] : products.map((p) => p.id));
  };

  const plural = (n, singular, pluralForma) =>
    `${n} ${n === 1 ? singular : pluralForma}`;

  /*
   * Exclusão de verdade — um item ou a seleção inteira, pelo MESMO caminho.
   *
   * O backend é que decide o que não pode ir (produto citado numa compra
   * recebida) e devolve a lista; a tela só conta o que aconteceu. Um "excluído
   * com sucesso" depois de o backend ter barrado metade leria como sucesso e
   * deixaria o lojista procurando o que mudou.
   */
  const excluir = async (lista) => {
    try {
      const { data } = await api.post("/products/delete", {
        ids: lista.map((p) => p.id),
      });

      if (data.apagados > 0) {
        toast.success(
          `${plural(data.apagados, "produto excluído", "produtos excluídos")}.`
        );
      }

      if (data.bloqueados?.length) {
        // Só os três primeiros nomes: numa seleção grande, a lista inteira
        // estoura o toast e ninguém lê o motivo, que é o que importa.
        const nomes = data.bloqueados.slice(0, 3).map((p) => p.name);
        const resto = data.bloqueados.length - nomes.length;

        toast.warn(
          `${plural(
            data.bloqueados.length,
            "produto não foi excluído",
            "produtos não foram excluídos"
          )} porque ${
            data.bloqueados.length === 1 ? "aparece" : "aparecem"
          } numa compra recebida: ${nomes.join(", ")}${
            resto > 0 ? ` e mais ${resto}` : ""
          }. Desative em vez de excluir.`
        );
      }

      if (!data.apagados && !data.bloqueados?.length) {
        toast.info("Estes produtos já não existiam.");
      }

      setSelecionados([]);
      await recarregar();
    } catch (err) {
      toastError(err);
    }
    setExcluindo([]);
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

      {/*
        Excluir é diferente de desativar, e o texto precisa dizer o que vai
        junto: o extrato de movimentação do produto é apagado com ele. As O.S.
        antigas continuam mostrando o item (a descrição é o que sai no PDF),
        só perdem o vínculo que alimenta o relatório de margem.
      */}
      <ConfirmationModal
        title={
          excluindo.length === 1
            ? `Excluir "${excluindo[0].name}"?`
            : `Excluir ${excluindo.length} produtos?`
        }
        open={excluindo.length > 0}
        onClose={() => setExcluindo([])}
        onConfirm={() => excluir(excluindo)}
      >
        {excluindo.length === 1 ? "Ele some" : "Eles somem"} do estoque de vez,
        junto com o histórico de movimentação. As O.S. antigas continuam
        mostrando o item, sem o vínculo de custo. Não tem volta — para só tirar
        de circulação, use Desativar.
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

      <Paper className={classes.mainPaper} variant="outlined" ref={paperRef}>
        {/*
          A faixa só aparece com algo selecionado. Ela diz o número em vez de
          "selecionados": excluir 3 e excluir 300 são decisões diferentes, e o
          número é o que separa as duas antes do clique.
        */}
        {podeExcluir && selecionados.length > 0 && (
          <div className={classes.selecao}>
            <Typography className={classes.contagem} variant="body2">
              {plural(selecionados.length, "selecionado", "selecionados")}
            </Typography>
            <Button size="small" onClick={() => setSelecionados([])}>
              Limpar seleção
            </Button>
            <Button
              size="small"
              variant="outlined"
              className={classes.perigo}
              startIcon={<DeleteOutlineIcon />}
              onClick={() =>
                setExcluindo(
                  products.filter((p) => selecionados.includes(p.id))
                )
              }
            >
              Excluir
            </Button>
          </div>
        )}
        <Table size="small">
          <TableHead>
            <TableRow>
              {podeExcluir && (
                <TableCell padding="checkbox">
                  <Checkbox
                    size="small"
                    color="primary"
                    inputProps={{ "aria-label": "Selecionar todos da lista" }}
                    checked={todosSelecionados}
                    indeterminate={
                      selecionados.length > 0 && !todosSelecionados
                    }
                    onChange={alternarTodos}
                    disabled={!products.length}
                  />
                </TableCell>
              )}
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
                  selected={selecionados.includes(product.id)}
                >
                  {podeExcluir && (
                    <TableCell padding="checkbox">
                      <Checkbox
                        size="small"
                        color="primary"
                        inputProps={{
                          "aria-label": `Selecionar ${product.name}`,
                        }}
                        checked={selecionados.includes(product.id)}
                        onChange={() => alternarSelecao(product.id)}
                      />
                    </TableCell>
                  )}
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
                    {podeExcluir && product.active && (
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
                    {/*
                      Excluir fica DEPOIS de desativar e é o único ícone em
                      vermelho: são vizinhos, e o irreversível tem de se
                      distinguir do reversível antes do clique.
                    */}
                    {podeExcluir && (
                      <Tooltip title="Excluir de vez">
                        <IconButton
                          size="small"
                          className={classes.perigo}
                          aria-label={`Excluir ${product.name}`}
                          onClick={() => setExcluindo([product])}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}

            {loading && <TableRowSkeleton columns={colunas} />}

            {!loading && !products.length && (
              <EmptyState
                colSpan={colunas}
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

      {/*
        O rodapé fica FORA do Paper que rola: dentro, ele desceria com a
        tabela e a pessoa teria de rolar até o fim para trocar de página.

        Ele é também o contador da tela — "1–20 de 5.059" responde de uma vez
        quantos itens estão à vista e quantos existem no filtro. Some quando
        não há nada, para a tela vazia não ficar com um "0–0 de 0" embaixo.
      */}
      {count > 0 && (
        <TablePagination
          component="div"
          count={count}
          page={pageNumber - 1}
          onChangePage={(e, novaPagina) => irParaPagina(novaPagina + 1)}
          rowsPerPage={porPagina}
          rowsPerPageOptions={OPCOES_POR_PAGINA}
          onChangeRowsPerPage={(e) => setPorPagina(Number(e.target.value))}
          labelRowsPerPage="Itens por página:"
          labelDisplayedRows={({ from, to, count: total }) =>
            `${from}–${to} de ${total.toLocaleString("pt-BR")}`
          }
          backIconButtonProps={{ "aria-label": "Página anterior" }}
          nextIconButtonProps={{ "aria-label": "Próxima página" }}
        />
      )}
    </MainContainer>
  );
};

export default Products;
