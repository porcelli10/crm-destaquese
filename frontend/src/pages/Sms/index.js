import React, { useCallback, useContext, useEffect, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import Paper from "@material-ui/core/Paper";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import Grid from "@material-ui/core/Grid";
import Chip from "@material-ui/core/Chip";
import Switch from "@material-ui/core/Switch";
import Tooltip from "@material-ui/core/Tooltip";
import IconButton from "@material-ui/core/IconButton";
import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import { toast } from "react-toastify";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";

const useStyles = makeStyles(theme => ({
  area: {
    flex: 1,
    padding: theme.spacing(1),
    overflowY: "auto",
  },
  cartao: {
    padding: theme.spacing(2),
    height: "100%",
  },
  numero: {
    fontSize: 30,
    fontWeight: 700,
    lineHeight: 1.1,
  },
  rotulo: {
    textTransform: "uppercase",
    fontSize: 10,
    letterSpacing: 1.2,
    color: theme.palette.text.secondary,
  },
  bloco: {
    marginTop: theme.spacing(3),
  },
  linhaForm: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "center",
    flexWrap: "wrap",
    marginBottom: theme.spacing(1),
  },
}));

const formatarData = valor =>
  valor ? new Date(valor).toLocaleString("pt-BR") : "—";

const ROTULO_TIPO = {
  credit: "Crédito",
  debit: "Envio",
  refund: "Estorno",
};

/**
 * Saldo de SMS, extrato e descadastros.
 *
 * Duas plateias na mesma tela, e a divisão é a mesma do backend: a empresa vê
 * o próprio saldo e administra a própria lista de descadastro; o super admin
 * ganha, embaixo, a tabela de todas as empresas — é ali que a Destaque-se
 * libera crédito e liga o SMS de quem contratou.
 */
const Sms = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const isSuper = Boolean(user?.super);

  const [saldo, setSaldo] = useState(null);
  const [extrato, setExtrato] = useState([]);
  const [descadastros, setDescadastros] = useState([]);
  const [empresas, setEmpresas] = useState([]);
  const [carregando, setCarregando] = useState(true);

  const [novoNumero, setNovoNumero] = useState("");
  const [creditoAberto, setCreditoAberto] = useState(false);
  const [creditoAlvo, setCreditoAlvo] = useState(null);
  const [creditoQtd, setCreditoQtd] = useState("");

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const [s, e] = await Promise.all([
        api.get("/sms/balance"),
        api.get("/sms/transactions"),
      ]);
      setSaldo(s.data);
      setExtrato(e.data.transactions || []);

      // Descadastro e painel são de admin: pedir para um usuário comum daria
      // 403 e um toast de erro numa tela que, para ele, funcionou.
      if (user?.profile === "admin") {
        const o = await api.get("/sms/opt-outs");
        setDescadastros(o.data.optOuts || []);
      }
      if (isSuper) {
        const c = await api.get("/sms/admin/companies");
        setEmpresas(c.data.companies || []);
      }
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [isSuper, user]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const handleDescadastrar = async () => {
    if (!novoNumero.trim()) return;
    try {
      await api.post("/sms/opt-outs", { number: novoNumero });
      setNovoNumero("");
      toast.success("Número descadastrado.");
      carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const handleReativar = async numero => {
    try {
      await api.delete(`/sms/opt-outs/${numero}`);
      toast.success("Número reativado.");
      carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const handleCreditar = async () => {
    try {
      await api.post("/sms/admin/credit", {
        companyId: creditoAlvo.companyId,
        segments: Number(creditoQtd),
        description: "Crédito liberado pelo painel",
      });
      toast.success("Crédito liberado.");
      setCreditoAberto(false);
      setCreditoQtd("");
      carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const handleAlternarEmpresa = async (empresa, campo, valor) => {
    try {
      await api.put(`/sms/admin/companies/${empresa.companyId}`, {
        [campo]: valor,
      });
      carregar();
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <MainContainer>
      <MainHeader>
        <Title subtitle="Créditos de SMS, histórico de consumo e números que pediram para não receber.">
          SMS
        </Title>
        <MainHeaderButtonsWrapper />
      </MainHeader>

      <div className={classes.area}>
        {/* Estado do serviço --------------------------------------------- */}
        <Grid container spacing={2}>
          <Grid item xs={12} sm={4}>
            <Paper className={classes.cartao} variant="outlined">
              <div className={classes.rotulo}>Saldo</div>
              <div className={classes.numero}>{saldo?.balance ?? "—"}</div>
              <Typography variant="caption" color="textSecondary">
                SMS disponíveis
              </Typography>
            </Paper>
          </Grid>
          <Grid item xs={12} sm={4}>
            <Paper className={classes.cartao} variant="outlined">
              <div className={classes.rotulo}>Enviados hoje</div>
              <div className={classes.numero}>{saldo?.usedToday ?? "—"}</div>
              <Typography variant="caption" color="textSecondary">
                {saldo?.dailyLimit > 0
                  ? `de ${saldo.dailyLimit} por dia`
                  : "sem limite diário"}
              </Typography>
            </Paper>
          </Grid>
          <Grid item xs={12} sm={4}>
            <Paper className={classes.cartao} variant="outlined">
              <div className={classes.rotulo}>Situação</div>
              <div style={{ marginTop: 8 }}>
                {!saldo?.enabled && (
                  <Chip size="small" label="SMS não contratado" />
                )}
                {saldo?.enabled && !saldo?.providerReady && (
                  <Chip
                    size="small"
                    label="Provedor não configurado"
                    color="secondary"
                  />
                )}
                {saldo?.enabled && saldo?.providerReady && (
                  <Chip size="small" label="Ativo" color="primary" />
                )}
              </div>
              <Typography variant="caption" color="textSecondary">
                {saldo?.enabled
                  ? `Provedor: ${saldo?.providerName}`
                  : "Fale com o suporte para contratar"}
              </Typography>
            </Paper>
          </Grid>
        </Grid>

        {/* Extrato -------------------------------------------------------- */}
        <div className={classes.bloco}>
          <Typography variant="subtitle1" gutterBottom>
            <strong>Extrato</strong>
          </Typography>
          <Paper variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Quando</TableCell>
                  <TableCell>Tipo</TableCell>
                  <TableCell align="right">SMS</TableCell>
                  <TableCell align="right">Saldo depois</TableCell>
                  <TableCell>Descrição</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {carregando && <TableRowSkeleton columns={5} />}
                {!carregando && extrato.length === 0 && (
                  <EmptyState
                    colSpan={5}
                    title="Nenhum movimento ainda"
                    description="Assim que houver crédito ou envio, o histórico aparece aqui."
                  />
                )}
                {extrato.map(linha => (
                  <TableRow key={linha.id}>
                    <TableCell>{formatarData(linha.createdAt)}</TableCell>
                    <TableCell>{ROTULO_TIPO[linha.type] || linha.type}</TableCell>
                    <TableCell align="right">
                      {linha.type === "debit" ? "-" : "+"}
                      {linha.segments}
                    </TableCell>
                    <TableCell align="right">{linha.balanceAfter}</TableCell>
                    <TableCell>{linha.description}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Paper>
        </div>

        {/* Descadastros --------------------------------------------------- */}
        {user?.profile === "admin" && (
          <div className={classes.bloco}>
            <Typography variant="subtitle1" gutterBottom>
              <strong>Não receber SMS</strong>
            </Typography>
            <Typography variant="body2" color="textSecondary" gutterBottom>
              Estes números são pulados em toda campanha. Quem pede para sair
              precisa parar de receber — é exigência da Anatel e da LGPD.
            </Typography>

            <div className={classes.linhaForm}>
              <TextField
                size="small"
                variant="outlined"
                label="Número"
                placeholder="5511999999999"
                value={novoNumero}
                onChange={e => setNovoNumero(e.target.value)}
              />
              <Button
                variant="outlined"
                color="primary"
                onClick={handleDescadastrar}
              >
                Descadastrar
              </Button>
            </div>

            <Paper variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Número</TableCell>
                    <TableCell>Origem</TableCell>
                    <TableCell>Desde</TableCell>
                    <TableCell align="right">Ações</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {!carregando && descadastros.length === 0 && (
                    <EmptyState
                      colSpan={4}
                      title="Nenhum número descadastrado"
                      description="Quem pedir para sair da lista aparece aqui."
                    />
                  )}
                  {descadastros.map(d => (
                    <TableRow key={d.id}>
                      <TableCell>{d.number}</TableCell>
                      <TableCell>{d.source}</TableCell>
                      <TableCell>{formatarData(d.createdAt)}</TableCell>
                      <TableCell align="right">
                        <Tooltip title="Voltar a permitir SMS para este número">
                          <IconButton
                            size="small"
                            aria-label="Reativar número"
                            onClick={() => handleReativar(d.number)}
                          >
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Paper>
          </div>
        )}

        {/* Painel da Destaque-se ------------------------------------------ */}
        {isSuper && (
          <div className={classes.bloco}>
            <Typography variant="subtitle1" gutterBottom>
              <strong>Empresas</strong>
            </Typography>
            <Typography variant="body2" color="textSecondary" gutterBottom>
              A conta no provedor é uma só. O teto diário existe para que um
              cliente disparando demais não derrube a reputação da conta e o SMS
              de todos os outros junto.
            </Typography>

            <Paper variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Empresa</TableCell>
                    <TableCell align="right">Saldo</TableCell>
                    <TableCell align="right">Hoje</TableCell>
                    <TableCell align="right">Teto/dia</TableCell>
                    <TableCell align="center">Ativo</TableCell>
                    <TableCell align="right">Ações</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {!carregando && empresas.length === 0 && (
                    <EmptyState
                      colSpan={6}
                      title="Nenhuma empresa com SMS"
                      description="Libere crédito para uma empresa e ela aparece aqui."
                    />
                  )}
                  {empresas.map(e => (
                    <TableRow key={e.companyId}>
                      <TableCell>
                        {e.companyName || `Empresa ${e.companyId}`}
                      </TableCell>
                      <TableCell align="right">{e.balance}</TableCell>
                      <TableCell align="right">{e.usedToday}</TableCell>
                      <TableCell align="right">
                        <TextField
                          size="small"
                          type="number"
                          defaultValue={e.dailyLimit}
                          style={{ width: 90 }}
                          onBlur={ev =>
                            Number(ev.target.value) !== e.dailyLimit &&
                            handleAlternarEmpresa(
                              e,
                              "dailyLimit",
                              Number(ev.target.value)
                            )
                          }
                        />
                      </TableCell>
                      <TableCell align="center">
                        <Switch
                          size="small"
                          checked={Boolean(e.enabled)}
                          onChange={ev =>
                            handleAlternarEmpresa(e, "enabled", ev.target.checked)
                          }
                          inputProps={{ "aria-label": "Ativar SMS da empresa" }}
                        />
                      </TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          variant="outlined"
                          color="primary"
                          onClick={() => {
                            setCreditoAlvo(e);
                            setCreditoAberto(true);
                          }}
                        >
                          Liberar crédito
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Paper>
          </div>
        )}
      </div>

      <Dialog
        open={creditoAberto}
        onClose={() => setCreditoAberto(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>
          Liberar crédito
          {creditoAlvo ? ` — ${creditoAlvo.companyName || creditoAlvo.companyId}` : ""}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="textSecondary" gutterBottom>
            A quantidade é em SMS (segmentos de 160 caracteres, ou 70 se a
            mensagem tiver acento).
          </Typography>
          <TextField
            autoFocus
            fullWidth
            type="number"
            variant="outlined"
            size="small"
            label="Quantidade"
            value={creditoQtd}
            onChange={e => setCreditoQtd(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreditoAberto(false)}>Cancelar</Button>
          <Button
            color="primary"
            variant="contained"
            disabled={!Number(creditoQtd)}
            onClick={handleCreditar}
          >
            Liberar
          </Button>
        </DialogActions>
      </Dialog>
    </MainContainer>
  );
};

export default Sms;
