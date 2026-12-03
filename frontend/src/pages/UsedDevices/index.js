import React, { useCallback, useContext, useEffect, useRef, useState } from "react";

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
import Chip from "@material-ui/core/Chip";
import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import SearchIcon from "@material-ui/icons/Search";
import SettingsOutlinedIcon from "@material-ui/icons/SettingsOutlined";
import PhoneIphoneOutlinedIcon from "@material-ui/icons/PhoneIphoneOutlined";
import PictureAsPdfOutlinedIcon from "@material-ui/icons/PictureAsPdfOutlined";
import ShoppingCartOutlinedIcon from "@material-ui/icons/ShoppingCartOutlined";
import WarningOutlinedIcon from "@material-ui/icons/ReportProblemOutlined";
import ListAltOutlinedIcon from "@material-ui/icons/ListAltOutlined";
import AddOutlinedIcon from "@material-ui/icons/AddOutlined";
import { toast } from "react-toastify";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import UsedDeviceModal from "../../components/UsedDeviceModal";
import UsedDeviceDetail from "../../components/UsedDeviceDetail";
import UsedDeviceSellModal from "../../components/UsedDeviceSellModal";
import DevicePriceTableModal from "../../components/DevicePriceTableModal";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import { SocketContext } from "../../context/Socket/SocketContext";
import { formatMoney } from "../../helpers/finance";
import { SITUACOES, baixarTermo, imeiValido, rotuloDoIdentificador, usaImei } from "../../helpers/aparelhosUsados";

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1),
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  resumo: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: theme.spacing(1),
    marginBottom: theme.spacing(1),
  },
  cartao: {
    padding: theme.spacing(1.25, 1.5),
    borderRadius: 12,
    border: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie,
  },
  rotulo: {
    fontSize: 11,
    fontWeight: 600,
    color: theme.palette.text.secondary,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  valor: { fontSize: "1.2rem", fontWeight: 700, fontVariantNumeric: "tabular-nums" },
  numero: { fontVariantNumeric: "tabular-nums" },
  linha: { cursor: "pointer" },
  imei: { fontSize: 12, opacity: 0.7, fontVariantNumeric: "tabular-nums" },
  situacao: { fontSize: 12, fontWeight: 600 },
  rodape: { display: "flex", justifyContent: "center", padding: theme.spacing(1) },
  filtros: { display: "flex", gap: 6, padding: theme.spacing(1, 0, 0.5) },
  selo: {
    display: "inline-block",
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    borderRadius: 4,
    padding: "1px 6px",
    marginRight: 6,
    verticalAlign: "middle",
  },
}));

const VERDE = "#16A34A";
const VERMELHO = "#DC2626";

const dataBr = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "—");

/**
 * Aparelhos usados: comprar (termo de aquisição), agregar peças e serviços,
 * vender (termo de venda e garantia). Lucro por aparelho na Margem.
 */
const UsedDevices = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const socketManager = useContext(SocketContext);
  const admin = user.profile === "admin";

  const [aba, setAba] = useState("disponivel");
  const [condicao, setCondicao] = useState("todos");
  const [condicaoDaCompra, setCondicaoDaCompra] = useState("usado");
  const [tabelaAberta, setTabelaAberta] = useState(false);
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const [aparelhos, setAparelhos] = useState([]);
  const [resumo, setResumo] = useState(null);
  const [temMais, setTemMais] = useState(false);
  const [carregando, setCarregando] = useState(false);

  const [compraAberta, setCompraAberta] = useState(false);
  const [editando, setEditando] = useState(null);
  const [detalhe, setDetalhe] = useState(null);
  const [vendaAberta, setVendaAberta] = useState(false);
  const [vendendo, setVendendo] = useState(null);
  const [configAberta, setConfigAberta] = useState(false);
  const [config, setConfig] = useState({ cidade: "", garantiaDias: 90 });

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const { data } = await api.get("/used-devices", {
        params: {
          status: aba === "todos" ? undefined : aba,
          condicao: condicao === "todos" ? undefined : condicao,
          searchParam: busca || undefined,
          pageNumber: pagina,
        },
      });
      setAparelhos((atual) => (pagina === 1 ? data.devices : [...atual, ...data.devices]));
      setResumo(data.resumo);
      setTemMais(data.hasMore);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [aba, condicao, busca, pagina]);

  useEffect(() => {
    const t = setTimeout(carregar, busca ? 400 : 0);
    return () => clearTimeout(t);
  }, [carregar, busca]);

  // O socket traz só o id: o custo não viaja para quem não é admin, então
  // quem está com a tela aberta recarrega pela API.
  const recarregar = useRef(carregar);
  recarregar.current = carregar;
  useEffect(() => {
    const socket = socketManager.getSocket(user.companyId);
    socket.on(`company-${user.companyId}-usedDevice`, () => recarregar.current());
    return () => socket.disconnect();
  }, [socketManager, user]);

  // Volta à primeira página; se já está nela, recarrega na hora.
  const doComeco = () => {
    if (pagina === 1) carregar();
    else setPagina(1);
  };

  const atualizado = (aparelho) => {
    setAparelhos((lista) => lista.map((a) => (a.id === aparelho.id ? aparelho : a)));
    setDetalhe((d) => (d && d.id === aparelho.id ? aparelho : d));
  };

  const abrirConfig = async () => {
    try {
      const { data } = await api.get("/used-devices/settings");
      setConfig({ cidade: data.cidade || "", garantiaDias: data.garantiaDias });
      setConfigAberta(true);
    } catch (err) {
      toastError(err);
    }
  };

  const salvarConfig = async () => {
    try {
      await api.put("/used-devices/settings", config);
      setConfigAberta(false);
      toast.success("Configuração salva.");
    } catch (err) {
      toastError(err);
    }
  };

  const termo = async (e, aparelho, tipo) => {
    e.stopPropagation();
    try {
      await baixarTermo(aparelho, tipo);
    } catch (err) {
      toastError(err);
    }
  };

  const colunas = admin ? 7 : 6;

  return (
    <MainContainer>
      <MainHeader>
        <Title subtitle="Novos e usados: estoque, preço, troca e venda, com o custo de cada aparelho.">
          Aparelhos
        </Title>
        <MainHeaderButtonsWrapper>
          <TextField
            placeholder="IMEI, nº de série, modelo ou nome"
            variant="outlined"
            size="small"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setPagina(1);
            }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" color="disabled" />
                </InputAdornment>
              ),
            }}
          />
          {admin && (
            <Button variant="outlined" color="primary" startIcon={<SettingsOutlinedIcon />} onClick={abrirConfig}>
              Termos
            </Button>
          )}
          <Button variant="outlined" color="primary" startIcon={<ListAltOutlinedIcon />} onClick={() => setTabelaAberta(true)}>
            Tabela de preços
          </Button>
          <Button
            variant="outlined"
            color="primary"
            startIcon={<ShoppingCartOutlinedIcon />}
            onClick={() => {
              setVendendo(null);
              setVendaAberta(true);
            }}
          >
            Vender aparelho
          </Button>
          <Button
            variant="outlined"
            color="primary"
            startIcon={<AddOutlinedIcon />}
            onClick={() => {
              setEditando(null);
              setCondicaoDaCompra("novo");
              setCompraAberta(true);
            }}
          >
            Cadastrar novo
          </Button>
          <Button
            variant="contained"
            color="primary"
            onClick={() => {
              setEditando(null);
              setCondicaoDaCompra("usado");
              setCompraAberta(true);
            }}
          >
            Comprar usado
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      <Paper className={classes.mainPaper} variant="outlined">
        {resumo && (
          <div className={classes.resumo}>
            <div className={classes.cartao}>
              <div className={classes.rotulo}>Em estoque</div>
              <div className={classes.valor}>{resumo.disponiveis}</div>
            </div>
            {admin && (
              <>
                <div className={classes.cartao}>
                  <div className={classes.rotulo}>Custo do estoque</div>
                  <div className={classes.valor} style={{ color: VERMELHO }}>
                    {formatMoney(resumo.custoEmEstoque)}
                  </div>
                  <div style={{ fontSize: 11, opacity: 0.7 }}>valor pago + peças aplicadas</div>
                </div>
                <div className={classes.cartao}>
                  <div className={classes.rotulo}>Preço pretendido</div>
                  <div className={classes.valor}>{formatMoney(resumo.precoPedidoEmEstoque)}</div>
                  <div style={{ fontSize: 11, opacity: 0.7 }}>soma dos que têm preço definido</div>
                </div>
              </>
            )}
          </div>
        )}

        <Tabs
          value={aba}
          onChange={(e, v) => {
            setAba(v);
            setPagina(1);
          }} indicatorColor="primary" textColor="primary">
          <Tab value="disponivel" label="Em estoque" />
          <Tab value="vendido" label="Vendidos" />
          <Tab value="todos" label="Todos" />
        </Tabs>

        <div className={classes.filtros}>
          {[
            ["todos", "Todos"],
            ["novo", "Novos"],
            ["usado", "Usados"],
          ].map(([v, r]) => (
            <Chip
              key={v}
              size="small"
              label={r}
              color={condicao === v ? "primary" : "default"}
              variant={condicao === v ? "default" : "outlined"}
              onClick={() => {
                setCondicao(v);
                setPagina(1);
              }}
            />
          ))}
        </div>

        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Nº</TableCell>
              <TableCell>Aparelho</TableCell>
              <TableCell>Bateria</TableCell>
              {admin && <TableCell align="right">Custo total</TableCell>}
              <TableCell align="right">Preço</TableCell>
              <TableCell>Situação</TableCell>
              <TableCell align="right">Termos</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {aparelhos.map((a) => {
              const situacao = SITUACOES[a.status] || SITUACOES.disponivel;
              const vendido = a.status === "vendido";
              const novo = a.condition === "novo";
              return (
                <TableRow key={a.id} hover className={classes.linha} onClick={() => setDetalhe(a)}>
                  <TableCell className={classes.numero}>{a.numero}</TableCell>
                  <TableCell>
                    <span
                      className={classes.selo}
                      style={novo ? { background: "rgba(22,163,74,0.12)", color: VERDE } : { background: "rgba(107,107,107,0.12)" }}
                    >
                      {novo ? "Novo" : "Usado"}
                    </span>
                    {a.rotulo}
                    <div className={classes.imei}>
                      {rotuloDoIdentificador(a.deviceType)} {a.imei1 || "—"}
                      {a.imei1 && usaImei(a.deviceType) && !imeiValido(a.imei1) && (
                        <Tooltip title="Não parece um IMEI válido — confira para a busca na venda achar o aparelho.">
                          <WarningOutlinedIcon style={{ fontSize: 12, marginLeft: 4, verticalAlign: "middle", color: "#B45309" }} />
                        </Tooltip>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className={classes.numero}>
                    {!novo && a.batteryHealth !== null && a.batteryHealth !== undefined ? `${a.batteryHealth}%` : "—"}
                  </TableCell>
                  {admin && (
                    <TableCell align="right" className={classes.numero}>
                      {formatMoney(a.totalCost)}
                      {a.costs.length > 0 && (
                        <div className={classes.imei}>{a.costs.length} peça(s)/serviço(s)</div>
                      )}
                    </TableCell>
                  )}
                  <TableCell align="right" className={classes.numero}>
                    {vendido ? (
                      <>
                        {formatMoney(a.salePrice)}
                        {admin && a.resultado && (
                          <div style={{ fontSize: 12, fontWeight: 600, color: a.resultado.lucro >= 0 ? VERDE : VERMELHO }}>
                            lucro {formatMoney(a.resultado.lucro)}
                          </div>
                        )}
                      </>
                    ) : a.askingPrice ? (
                      formatMoney(a.askingPrice)
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>
                    <span className={classes.situacao} style={{ color: situacao.cor }}>{situacao.rotulo}</span>
                    <div className={classes.imei}>
                      {vendido
                        ? `vendido em ${dataBr(a.soldAt)} · ${a.buyerName || ""}`
                        : `${novo ? "cadastrado" : "comprado"} em ${dataBr(a.purchasedAt)}`}
                    </div>
                  </TableCell>
                  <TableCell align="right" style={{ whiteSpace: "nowrap" }}>
                    {!novo && a.sellerName && (
                      <Tooltip title="Termo de aquisição (vendedor)">
                        <IconButton size="small" aria-label="Termo de aquisição" onClick={(e) => termo(e, a, "compra")}>
                          <PictureAsPdfOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                    {vendido ? (
                      <Tooltip title="Termo de venda e garantia (cliente)">
                        <IconButton size="small" aria-label="Termo de venda" color="primary" onClick={(e) => termo(e, a, "venda")}>
                          <PictureAsPdfOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    ) : a.status === "disponivel" ? (
                      <Tooltip title="Vender este aparelho">
                        <IconButton
                          size="small"
                          aria-label="Vender"
                          color="primary"
                          onClick={(e) => {
                            e.stopPropagation();
                            setVendendo(a);
                            setVendaAberta(true);
                          }}
                        >
                          <ShoppingCartOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}

            {carregando && <TableRowSkeleton columns={colunas} />}

            {!carregando && !aparelhos.length && (
              <EmptyState
                colSpan={colunas}
                icon={<PhoneIphoneOutlinedIcon />}
                title={busca ? "Nenhum aparelho com esse IMEI, modelo ou nome" : aba === "vendido" ? "Nenhum aparelho vendido ainda" : "Nenhum aparelho em estoque"}
                description={
                  busca
                    ? "Confira os dígitos do IMEI ou procure pelo modelo."
                    : "Cadastre um aparelho novo ou registre a compra de um usado — o termo de aquisição do usado sai pronto para o vendedor assinar."
                }
              />
            )}
          </TableBody>
        </Table>

        {temMais && !carregando && (
          <div className={classes.rodape}>
            <Button onClick={() => setPagina((p) => p + 1)}>Carregar mais</Button>
          </div>
        )}
      </Paper>

      <UsedDeviceModal
        open={compraAberta}
        aparelho={editando}
        condicao={condicaoDaCompra}
        onClose={() => setCompraAberta(false)}
        onSalvo={(aparelho, novo) => {
          if (novo && aparelho.condition === "novo") {
            toast.success(`Aparelho novo nº ${aparelho.numero} no estoque.`);
            doComeco();
          } else if (novo && !aparelho.sellerName) {
            toast.success(`Aparelho nº ${aparelho.numero} no estoque.`);
            doComeco();
          } else if (novo) {
            toast.success(`Aparelho nº ${aparelho.numero} no estoque. Baixando o termo de aquisição...`);
            baixarTermo(aparelho, "compra").catch(toastError);
            doComeco();
          } else {
            atualizado(aparelho);
          }
        }}
      />

      <UsedDeviceDetail
        open={Boolean(detalhe)}
        aparelho={detalhe}
        onClose={() => setDetalhe(null)}
        onAtualizado={atualizado}
        onEditar={(a) => {
          setEditando(a);
          setCompraAberta(true);
        }}
        onVender={(a) => {
          setDetalhe(null);
          setVendendo(a);
          setVendaAberta(true);
        }}
      />

      <DevicePriceTableModal open={tabelaAberta} onClose={() => setTabelaAberta(false)} />

      <UsedDeviceSellModal
        open={vendaAberta}
        aparelho={vendendo}
        onClose={() => setVendaAberta(false)}
        onVendido={(a) => {
          atualizado(a);
          doComeco();
        }}
      />

      <Dialog open={configAberta} onClose={() => setConfigAberta(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Termos de aquisição e venda</DialogTitle>
        <DialogContent>
          <TextField
            label="Cidade do termo"
            placeholder="Rio de Janeiro - RJ"
            value={config.cidade}
            onChange={(e) => setConfig((c) => ({ ...c, cidade: e.target.value }))}
            variant="outlined"
            margin="dense"
            fullWidth
            helperText="Sai na linha da data: “Rio de Janeiro - RJ, 16 de novembro de 2026”."
          />
          <TextField
            label="Garantia padrão na venda (dias)"
            type="number"
            value={config.garantiaDias}
            onChange={(e) => setConfig((c) => ({ ...c, garantiaDias: e.target.value }))}
            variant="outlined"
            margin="dense"
            fullWidth
            inputProps={{ min: 0 }}
            helperText="Sugerida em cada venda; dá para mudar na hora. 90 dias = 3 meses."
          />
          <div style={{ fontSize: 12, opacity: 0.7, marginTop: 8 }}>
            A logo e a cor dos termos são as mesmas da O.S. (Ordens de Serviço › Logo e cor).
          </div>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfigAberta(false)}>Cancelar</Button>
          <Button variant="contained" color="primary" onClick={salvarConfig}>Salvar</Button>
        </DialogActions>
      </Dialog>
    </MainContainer>
  );
};

export default UsedDevices;
