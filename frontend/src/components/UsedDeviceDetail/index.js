import React, { useContext, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Grid from "@material-ui/core/Grid";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import Checkbox from "@material-ui/core/Checkbox";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Tabs from "@material-ui/core/Tabs";
import Tab from "@material-ui/core/Tab";
import { makeStyles } from "@material-ui/core/styles";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import PictureAsPdfOutlinedIcon from "@material-ui/icons/PictureAsPdfOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { toast } from "react-toastify";
import { AuthContext } from "../../context/Auth/AuthContext";
import { valorEmReais } from "../../helpers/valorEmReais";
import { formatMoney } from "../../helpers/finance";
import { SITUACOES, baixarTermo, usaImei } from "../../helpers/aparelhosUsados";
import ProductPicker from "../ProductPicker";
import ConfirmationModal from "../ConfirmationModal";
import UsedDevicePhotos from "../UsedDevicePhotos";

const useStyles = makeStyles((theme) => ({
  secao: {
    fontSize: 11,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    color: theme.palette.text.secondary,
    margin: theme.spacing(2, 0, 0.5),
  },
  campo: { fontSize: "0.8125rem", marginBottom: 2 },
  rotulo: { color: theme.palette.text.secondary },
  resumo: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
    gap: theme.spacing(1),
    marginTop: theme.spacing(1),
  },
  cartao: {
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 10,
    padding: theme.spacing(1, 1.5),
    backgroundColor: theme.palette.superficie,
  },
  cartaoRotulo: {
    fontSize: 10.5,
    fontWeight: 600,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: theme.palette.text.secondary,
  },
  cartaoValor: { fontSize: "1.1rem", fontWeight: 700, fontVariantNumeric: "tabular-nums" },
  numero: { fontVariantNumeric: "tabular-nums" },
}));

const VERDE = "#16A34A";
const VERMELHO = "#DC2626";

const dataBr = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "—");

/**
 * O aparelho e o que foi gasto nele. A aba "Custos" agrega peça do estoque
 * (baixa o saldo pelo mesmo caminho da O.S.) ou custo avulso (serviço de
 * terceiro). Valores só aparecem para admin.
 */
const UsedDeviceDetail = ({ open, onClose, aparelho, onAtualizado, onEditar, onVender }) => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const admin = user.profile === "admin";

  const [tipo, setTipo] = useState("estoque");
  const [peca, setPeca] = useState(null);
  const [pecaTexto, setPecaTexto] = useState("");
  const [quantidade, setQuantidade] = useState("1");
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [lancarNoCaixa, setLancarNoCaixa] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [confirmar, setConfirmar] = useState(null);

  if (!aparelho) return null;

  const disponivel = aparelho.status === "disponivel";
  const situacao = SITUACOES[aparelho.status] || SITUACOES.disponivel;

  const limpar = () => {
    setPeca(null);
    setPecaTexto("");
    setQuantidade("1");
    setDescricao("");
    setValor("");
  };

  const adicionar = async () => {
    setSalvando(true);
    try {
      const corpo =
        tipo === "estoque"
          ? { kind: "estoque", productId: peca?.id, quantity: Number(quantidade) || 1 }
          : { kind: "avulso", description: descricao, unitCost: valorEmReais(valor), lancarNoCaixa };
      if (tipo === "estoque" && !peca) {
        toast.error("Escolha a peça do estoque.");
        return;
      }
      const { data } = await api.post(`/used-devices/${aparelho.id}/costs`, corpo);
      onAtualizado(data);
      limpar();
      toast.success(tipo === "estoque" ? "Peça aplicada e baixada do estoque." : "Custo lançado.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const remover = async (custo) => {
    try {
      const { data } = await api.delete(`/used-devices/${aparelho.id}/costs/${custo.id}`);
      onAtualizado(data);
      toast.success(custo.kind === "estoque" ? "Peça devolvida ao estoque." : "Custo removido.");
    } catch (err) {
      toastError(err);
    }
  };

  const acaoAdmin = async (rota, mensagem) => {
    try {
      const { data } = await api.post(`/used-devices/${aparelho.id}/${rota}`);
      onAtualizado(data);
      toast.success(mensagem);
    } catch (err) {
      toastError(err);
    }
  };

  const termo = async (tipoTermo) => {
    try {
      await baixarTermo(aparelho, tipoTermo);
    } catch (err) {
      toastError(err);
    }
  };

  const campo = (rotulo, valorCampo) => (
    <div className={classes.campo}>
      <span className={classes.rotulo}>{rotulo}: </span>
      {valorCampo || "—"}
    </div>
  );

  const cartao = (rotulo, valorCartao, cor, dica) => (
    <div className={classes.cartao}>
      <div className={classes.cartaoRotulo}>{rotulo}</div>
      <div className={classes.cartaoValor} style={{ color: cor }}>{valorCartao}</div>
      {dica && <div style={{ fontSize: 11, opacity: 0.7 }}>{dica}</div>}
    </div>
  );

  const r = aparelho.resultado;
  const fotosDe = (etapa) => (aparelho.photos || []).filter((f) => f.stage === etapa);
  // Prova do estado do aparelho: quem tirou ou um admin apaga (o servidor confere).
  const podeApagarFoto = (f) => admin || f.userId === user.id;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      <DialogTitle>
        Aparelho nº {aparelho.numero} · {aparelho.rotulo}{" "}
        <span style={{ fontSize: 13, color: situacao.cor, fontWeight: 600 }}>({situacao.rotulo})</span>
      </DialogTitle>
      <DialogContent dividers>
        {admin && (
          <div className={classes.resumo}>
            {cartao("Valor pago", formatMoney(aparelho.purchasePrice))}
            {cartao("Peças e serviços", formatMoney(aparelho.costsTotal))}
            {cartao("Custo total", formatMoney(aparelho.totalCost), VERMELHO)}
            {r
              ? cartao(
                  "Lucro da venda",
                  formatMoney(r.lucro),
                  r.lucro >= 0 ? VERDE : VERMELHO,
                  `vendido por ${formatMoney(r.receita)}${r.margem !== null ? ` · margem ${r.margem}%` : ""}`
                )
              : aparelho.askingPrice
              ? cartao(
                  "Lucro previsto",
                  formatMoney(aparelho.askingPrice - aparelho.totalCost),
                  aparelho.askingPrice - aparelho.totalCost >= 0 ? VERDE : VERMELHO,
                  `pelo preço pretendido de ${formatMoney(aparelho.askingPrice)}`
                )
              : null}
          </div>
        )}

        <Grid container spacing={2}>
          <Grid item xs={12} sm={6}>
            <div className={classes.secao}>Aparelho</div>
            {usaImei(aparelho.deviceType) ? (
              <>
                {campo("IMEI 1", aparelho.imei1)}
                {campo("IMEI 2", aparelho.imei2)}
              </>
            ) : (
              campo("Número de série", aparelho.imei1)
            )}
            {campo("Condição", aparelho.condition === "novo" ? "Novo" : "Usado")}
            {aparelho.condition !== "novo" &&
              campo("Bateria", aparelho.batteryHealth !== null ? `${aparelho.batteryHealth}%` : null)}
            {campo("Ciclos de bateria", aparelho.batteryCycles ?? null)}
            {campo("Preço pretendido", aparelho.askingPrice ? formatMoney(aparelho.askingPrice) : null)}
            {campo(
              "Garantia (cadastro)",
              [aparelho.warrantyPlanDays ? `${aparelho.warrantyPlanDays} dias` : null, aparelho.warrantyNote]
                .filter(Boolean)
                .join(" · ") || null
            )}
            {campo("Observação técnica", aparelho.technicalNote)}
            {campo("Anotação interna", aparelho.notes)}
          </Grid>
          <Grid item xs={12} sm={6}>
            <div className={classes.secao}>{aparelho.condition === "novo" ? "Entrada" : "Compra"}</div>
            {campo(aparelho.condition === "novo" ? "Cadastrado em" : "Comprado em", dataBr(aparelho.purchasedAt))}
            {campo("Vendedor", aparelho.sellerName)}
            {campo("CPF", aparelho.sellerDocument)}
            {campo("Telefone", aparelho.sellerPhone)}
            {campo("Registrado por", aparelho.user?.name)}
            {aparelho.status === "vendido" && (
              <>
                <div className={classes.secao}>Venda</div>
                {campo("Vendido em", dataBr(aparelho.soldAt))}
                {campo("Comprador", aparelho.buyerName)}
                {campo("Valor", formatMoney(aparelho.salePrice))}
                {campo("Pagamento", aparelho.salePaymentMethod)}
                {campo("Garantia", aparelho.warrantyDays ? `${aparelho.warrantyDays} dias` : null)}
                {campo("Vendido por", aparelho.soldBy?.name)}
              </>
            )}
          </Grid>
        </Grid>

        <Grid container spacing={2}>
          <Grid item xs={12} sm={aparelho.status === "vendido" ? 6 : 12}>
            <div className={classes.secao}>Fotos na compra</div>
            <UsedDevicePhotos
              etapa="compra"
              salvas={fotosDe("compra")}
              aparelhoId={aparelho.id}
              onAtualizado={onAtualizado}
              podeAdicionar={aparelho.status !== "cancelado"}
              podeApagar={podeApagarFoto}
            />
          </Grid>
          {aparelho.status === "vendido" && (
            <Grid item xs={12} sm={6}>
              <div className={classes.secao}>Fotos na venda</div>
              <UsedDevicePhotos
                etapa="venda"
                salvas={fotosDe("venda")}
                aparelhoId={aparelho.id}
                onAtualizado={onAtualizado}
                podeApagar={podeApagarFoto}
              />
            </Grid>
          )}
        </Grid>

        <div className={classes.secao}>Peças e serviços aplicados antes da venda</div>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Descrição</TableCell>
              <TableCell>Origem</TableCell>
              <TableCell align="right">Qtd</TableCell>
              {admin && <TableCell align="right">Custo</TableCell>}
              {disponivel && <TableCell align="right" />}
            </TableRow>
          </TableHead>
          <TableBody>
            {aparelho.costs.map((c) => (
              <TableRow key={c.id}>
                <TableCell>{c.description}</TableCell>
                <TableCell>
                  {c.kind === "estoque" ? "Estoque" : c.lancadoNoCaixa ? "Avulso (no Caixa)" : "Avulso"}
                </TableCell>
                <TableCell align="right" className={classes.numero}>{c.quantity}</TableCell>
                {admin && (
                  <TableCell align="right" className={classes.numero}>{formatMoney(c.totalCost)}</TableCell>
                )}
                {disponivel && (
                  <TableCell align="right">
                    <Tooltip title={c.kind === "estoque" ? "Remover e devolver a peça ao estoque" : "Remover custo"}>
                      <IconButton size="small" aria-label="Remover custo" onClick={() => remover(c)}>
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                )}
              </TableRow>
            ))}
            {!aparelho.costs.length && (
              <TableRow>
                <TableCell colSpan={5} style={{ opacity: 0.7 }}>
                  Nenhuma peça ou serviço aplicado. O custo do aparelho é só o valor pago.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>

        {disponivel && (
          <>
            <Tabs value={tipo} onChange={(e, v) => setTipo(v)} indicatorColor="primary" textColor="primary" style={{ marginTop: 8 }}>
              <Tab value="estoque" label="Peça do estoque" />
              <Tab value="avulso" label="Custo avulso" />
            </Tabs>
            {tipo === "estoque" ? (
              <Grid container spacing={1} alignItems="center">
                <Grid item xs={12} sm={8}>
                  <ProductPicker
                    value={peca?.id}
                    description={pecaTexto}
                    onPick={(p) => {
                      setPeca(p);
                      setPecaTexto(p.name);
                    }}
                    onType={(t) => {
                      setPecaTexto(t);
                      setPeca(null);
                    }}
                  />
                </Grid>
                <Grid item xs={6} sm={2}>
                  <TextField label="Qtd" type="number" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} variant="outlined" margin="dense" fullWidth inputProps={{ min: 1 }} />
                </Grid>
                <Grid item xs={6} sm={2}>
                  <Button fullWidth variant="outlined" color="primary" onClick={adicionar} disabled={salvando || !peca}>
                    Aplicar
                  </Button>
                </Grid>
                <Grid item xs={12}>
                  <span style={{ fontSize: 12, opacity: 0.7 }}>
                    A peça sai do estoque e entra no custo do aparelho pelo custo médio. Não vira despesa no Caixa: ela já foi paga na compra da peça.
                  </span>
                </Grid>
              </Grid>
            ) : (
              <Grid container spacing={1} alignItems="center">
                <Grid item xs={12} sm={6}>
                  <TextField label="Descrição" value={descricao} onChange={(e) => setDescricao(e.target.value)} variant="outlined" margin="dense" fullWidth placeholder="Troca de tela na assistência X" />
                </Grid>
                <Grid item xs={6} sm={3}>
                  <TextField label="Valor" value={valor} onChange={(e) => setValor(e.target.value)} variant="outlined" margin="dense" fullWidth InputProps={{ startAdornment: <span style={{ marginRight: 4 }}>R$</span> }} />
                </Grid>
                <Grid item xs={6} sm={3}>
                  <Button fullWidth variant="outlined" color="primary" onClick={adicionar} disabled={salvando}>
                    Lançar
                  </Button>
                </Grid>
                <Grid item xs={12}>
                  <FormControlLabel
                    control={<Checkbox size="small" color="primary" checked={lancarNoCaixa} onChange={(e) => setLancarNoCaixa(e.target.checked)} />}
                    label="Lançar como despesa no Caixa (desmarque se já lançou à mão)"
                  />
                </Grid>
              </Grid>
            )}
          </>
        )}
      </DialogContent>
      <DialogActions style={{ flexWrap: "wrap", gap: 4 }}>
        {aparelho.condition !== "novo" && aparelho.sellerName && (
          <Button startIcon={<PictureAsPdfOutlinedIcon />} onClick={() => termo("compra")}>Termo de aquisição</Button>
        )}
        {aparelho.status === "vendido" && (
          <Button startIcon={<PictureAsPdfOutlinedIcon />} onClick={() => termo("venda")}>Termo de venda</Button>
        )}
        <div style={{ flex: 1 }} />
        {admin && disponivel && (
          <Button style={{ color: VERMELHO }} onClick={() => setConfirmar("cancelar")}>Cancelar compra</Button>
        )}
        {admin && aparelho.status === "vendido" && (
          <Button style={{ color: VERMELHO }} onClick={() => setConfirmar("desfazer")}>Desfazer venda</Button>
        )}
        {aparelho.status !== "cancelado" && (
          <Button variant="outlined" color="primary" onClick={() => onEditar(aparelho)}>Editar</Button>
        )}
        {disponivel && (
          <Button variant="contained" color="primary" onClick={() => onVender(aparelho)}>Vender</Button>
        )}
        <Button onClick={onClose}>Fechar</Button>
      </DialogActions>

      <ConfirmationModal
        title={confirmar === "cancelar" ? "Cancelar a compra deste aparelho?" : "Desfazer a venda deste aparelho?"}
        open={Boolean(confirmar)}
        onClose={() => setConfirmar(null)}
        onConfirm={() =>
          confirmar === "cancelar"
            ? acaoAdmin("cancel", "Compra cancelada.")
            : acaoAdmin("undo-sale", "Venda desfeita; o aparelho voltou ao estoque.")
        }
      >
        {confirmar === "cancelar"
          ? "Use quando a compra foi registrada por engano. As peças aplicadas voltam ao estoque e as despesas (compra e custos avulsos) saem do Caixa."
          : "O aparelho volta para o estoque e a receita da venda sai do Caixa. O termo de venda já entregue deixa de valer."}
      </ConfirmationModal>
    </Dialog>
  );
};

export default UsedDeviceDetail;
