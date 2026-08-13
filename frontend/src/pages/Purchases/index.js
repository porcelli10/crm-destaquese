import React, { useState, useEffect, useCallback, useContext } from "react";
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
import MenuItem from "@material-ui/core/MenuItem";
import Tooltip from "@material-ui/core/Tooltip";
import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import EditIcon from "@material-ui/icons/Edit";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import CallReceivedIcon from "@material-ui/icons/CallReceivedOutlined";
import LocalShippingOutlinedIcon from "@material-ui/icons/LocalShippingOutlined";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import Tag from "../../components/Tag";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import ConfirmationModal from "../../components/ConfirmationModal";
import PurchaseModal from "../../components/PurchaseModal";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import { formatMoney } from "../../helpers/products";

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1),
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  filtros: {
    display: "flex",
    gap: theme.spacing(1),
    marginBottom: theme.spacing(1),
  },
  dica: {
    fontSize: "0.6875rem",
    color: theme.palette.tintaFraca,
  },
}));

const Purchases = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  const [purchases, setPurchases] = useState([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [selecionada, setSelecionada] = useState(null);
  const [excluindo, setExcluindo] = useState(null);
  const [recebendo, setRecebendo] = useState(null);
  const [fornecedorOpen, setFornecedorOpen] = useState(false);
  const [novoFornecedor, setNovoFornecedor] = useState({ name: "", phone: "" });

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/purchases", {
        params: { status: status || undefined },
      });
      setPurchases(data.purchases || []);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const receber = async (purchase) => {
    try {
      await api.post(`/purchases/${purchase.id}/receive`);
      toast.success(
        "Entrada registrada: o estoque foi somado e o custo médio recalculado."
      );
      await carregar();
    } catch (err) {
      toastError(err);
    }
    setRecebendo(null);
  };

  const excluir = async (purchase) => {
    try {
      await api.delete(`/purchases/${purchase.id}`);
      toast.success("Compra removida.");
      await carregar();
    } catch (err) {
      toastError(err);
    }
    setExcluindo(null);
  };

  const salvarFornecedor = async () => {
    if (!novoFornecedor.name || novoFornecedor.name.trim().length < 2) {
      toast.warn("Informe o nome do fornecedor.");
      return;
    }
    try {
      await api.post("/purchases/suppliers", novoFornecedor);
      toast.success("Fornecedor cadastrado.");
      setFornecedorOpen(false);
      setNovoFornecedor({ name: "", phone: "" });
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <MainContainer>
      <PurchaseModal
        open={modalOpen}
        purchaseId={selecionada}
        onClose={() => {
          setModalOpen(false);
          setSelecionada(null);
        }}
        onSaved={carregar}
      />

      <ConfirmationModal
        title={recebendo ? `Dar entrada na compra #${recebendo.id}?` : ""}
        open={Boolean(recebendo)}
        onClose={() => setRecebendo(null)}
        onConfirm={() => receber(recebendo)}
      >
        As peças entram no estoque e o custo médio é recalculado. Isto não tem
        desfazer: para corrigir depois, seria preciso lançar uma saída manual.
      </ConfirmationModal>

      <ConfirmationModal
        title={excluindo ? `Excluir a compra #${excluindo.id}?` : ""}
        open={Boolean(excluindo)}
        onClose={() => setExcluindo(null)}
        onConfirm={() => excluir(excluindo)}
      >
        Só rascunho pode ser excluído. Nada sai do estoque.
      </ConfirmationModal>

      <Dialog
        open={fornecedorOpen}
        onClose={() => setFornecedorOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Novo fornecedor</DialogTitle>
        <DialogContent dividers>
          <TextField
            label="Nome"
            value={novoFornecedor.name}
            onChange={(e) =>
              setNovoFornecedor((a) => ({ ...a, name: e.target.value }))
            }
            variant="outlined"
            margin="dense"
            fullWidth
            autoFocus
          />
          <TextField
            label="Telefone"
            value={novoFornecedor.phone}
            onChange={(e) =>
              setNovoFornecedor((a) => ({ ...a, phone: e.target.value }))
            }
            variant="outlined"
            margin="dense"
            fullWidth
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setFornecedorOpen(false)} color="secondary">
            Cancelar
          </Button>
          <Button onClick={salvarFornecedor} color="primary" variant="contained">
            Salvar
          </Button>
        </DialogActions>
      </Dialog>

      <MainHeader>
        <Title subtitle="Entrada de mercadoria. Receber a compra soma o estoque e recalcula o custo médio.">
          Compras
        </Title>
        <MainHeaderButtonsWrapper>
          <Button
            variant="outlined"
            color="primary"
            startIcon={<LocalShippingOutlinedIcon />}
            onClick={() => setFornecedorOpen(true)}
          >
            Novo fornecedor
          </Button>
          <Button
            variant="contained"
            color="primary"
            onClick={() => {
              setSelecionada(null);
              setModalOpen(true);
            }}
          >
            Nova compra
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      <Paper className={classes.mainPaper} variant="outlined">
        <div className={classes.filtros}>
          <TextField
            select
            size="small"
            variant="outlined"
            label="Situação"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            style={{ minWidth: 160 }}
          >
            <MenuItem value="">Todas</MenuItem>
            <MenuItem value="rascunho">Rascunho</MenuItem>
            <MenuItem value="recebida">Recebida</MenuItem>
          </TextField>
        </div>

        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Compra</TableCell>
              <TableCell>Fornecedor</TableCell>
              <TableCell>Itens</TableCell>
              <TableCell>Situação</TableCell>
              <TableCell align="right">Total</TableCell>
              <TableCell align="center">Ações</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {purchases.map((purchase) => (
              <TableRow key={purchase.id}>
                <TableCell>
                  #{purchase.id}
                  {purchase.invoiceNumber && (
                    <div className={classes.dica}>
                      Nota {purchase.invoiceNumber}
                    </div>
                  )}
                </TableCell>
                <TableCell>{purchase.supplier?.name || "—"}</TableCell>
                <TableCell>{purchase.items?.length || 0}</TableCell>
                <TableCell>
                  {purchase.status === "recebida" ? (
                    <Tag color="#16A34A">Recebida</Tag>
                  ) : (
                    <Tag color="#F97316">Rascunho</Tag>
                  )}
                </TableCell>
                <TableCell align="right">
                  {formatMoney(purchase.totalValue)}
                </TableCell>
                <TableCell align="center">
                  {purchase.status !== "recebida" && (
                    <Tooltip title="Dar entrada no estoque">
                      <IconButton
                        size="small"
                        aria-label={`Dar entrada na compra ${purchase.id}`}
                        onClick={() => setRecebendo(purchase)}
                      >
                        <CallReceivedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                  <Tooltip
                    title={
                      purchase.status === "recebida" ? "Ver" : "Editar"
                    }
                  >
                    <IconButton
                      size="small"
                      aria-label={`Abrir compra ${purchase.id}`}
                      onClick={() => {
                        setSelecionada(purchase.id);
                        setModalOpen(true);
                      }}
                    >
                      <EditIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  {user.profile === "admin" && purchase.status !== "recebida" && (
                    <Tooltip title="Excluir">
                      <IconButton
                        size="small"
                        aria-label={`Excluir compra ${purchase.id}`}
                        onClick={() => setExcluindo(purchase)}
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                </TableCell>
              </TableRow>
            ))}

            {loading && <TableRowSkeleton columns={6} />}

            {!loading && !purchases.length && (
              <EmptyState
                colSpan={6}
                icon={<LocalShippingOutlinedIcon />}
                title="Nenhuma compra registrada"
                description="Registre a entrada de mercadoria para o estoque somar sozinho e o custo médio ficar correto."
              />
            )}
          </TableBody>
        </Table>
      </Paper>
    </MainContainer>
  );
};

export default Purchases;
