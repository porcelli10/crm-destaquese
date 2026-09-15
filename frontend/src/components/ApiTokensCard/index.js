import React, { useCallback, useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import IconButton from "@material-ui/core/IconButton";
import MenuItem from "@material-ui/core/MenuItem";
import Paper from "@material-ui/core/Paper";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import BlockOutlinedIcon from "@material-ui/icons/BlockOutlined";
import FileCopyOutlinedIcon from "@material-ui/icons/FileCopyOutlined";

import ConfirmationModal from "../ConfirmationModal";
import copiarTexto from "../../helpers/copiarTexto";
import { check } from "../Can";
import { AuthContext } from "../../context/Auth/AuthContext";
import { WhatsAppsContext } from "../../context/WhatsApp/WhatsAppsContext";
import toastError from "../../errors/toastError";
import api from "../../services/api";

const useStyles = makeStyles(theme => ({
  card: {
    padding: theme.spacing(2),
    marginBottom: theme.spacing(2),
    border: `1px solid ${theme.palette.borda}`,
    boxShadow: "none"
  },
  form: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "flex-start",
    flexWrap: "wrap",
    marginTop: theme.spacing(1)
  },
  nome: { minWidth: 220, flex: 1 },
  conexao: { minWidth: 220 },
  tokenNovo: {
    marginTop: theme.spacing(2),
    padding: theme.spacing(1.5),
    borderRadius: 6,
    background: theme.palette.superficie2,
    border: `1px solid ${theme.palette.borda}`
  },
  tokenValor: {
    fontFamily: "monospace",
    fontSize: 14,
    wordBreak: "break-all",
    marginRight: theme.spacing(1)
  },
  mono: { fontFamily: "monospace" },
  revogado: { color: theme.palette.tintaFraca, textDecoration: "line-through" },
  ajuda: { color: theme.palette.tintaSuave, marginTop: theme.spacing(1) }
}));

const quando = valor =>
  valor ? new Date(valor).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";

/**
 * Tokens de API da empresa: cria, copia UMA vez, revoga.
 *
 * O token da conexão continua valendo em toda rota externa; este existe para
 * quem integra sem passar pela tela de Conexões — e para poder revogar o
 * acesso de UM integrador sem trocar o token da conexão inteira, que
 * derrubaria o agente de IA junto.
 *
 * Só admin vê o cartão. A régua sai do `check` exportado pelo `Can`, e ela
 * decide o FETCH, não só o desenho: a rota é de admin e um atendente que
 * abrisse a aba levaria um 403 vindo de um cartão que ele nem vê.
 */
const ApiTokensCard = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const { whatsApps } = useContext(WhatsAppsContext);
  const ehAdmin = check(user, "drawer-admin-items:view");

  const [tokens, setTokens] = useState([]);
  const [nome, setNome] = useState("");
  const [whatsappId, setWhatsappId] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [tokenNovo, setTokenNovo] = useState(null);
  const [aRevogar, setARevogar] = useState(null);

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get("/api-tokens");
      setTokens(data.tokens || []);
    } catch (err) {
      toastError(err);
    }
  }, []);

  useEffect(() => {
    if (ehAdmin) carregar();
  }, [ehAdmin, carregar]);

  if (!ehAdmin) return null;

  const conexoes = (whatsApps || []).map(w => ({ id: w.id, name: w.name }));

  const criar = async e => {
    e.preventDefault();
    setSalvando(true);
    try {
      const { data } = await api.post("/api-tokens", {
        name: nome,
        whatsappId: whatsappId || null
      });
      setTokenNovo({ token: data.token, name: data.registro.name });
      setNome("");
      setWhatsappId("");
      await carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const copiar = async () => {
    if (await copiarTexto(tokenNovo.token)) {
      toast.success("Token copiado");
    } else {
      toast.error("Não foi possível copiar — selecione o texto e copie à mão");
    }
  };

  const revogar = async () => {
    try {
      await api.delete(`/api-tokens/${aRevogar.id}`);
      toast.success(`Token "${aRevogar.name}" revogado`);
      setARevogar(null);
      await carregar();
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <Paper className={classes.card} variant="outlined">
      <Typography variant="h6">Tokens de API</Typography>
      <Typography variant="body2" className={classes.ajuda}>
        Para integrar sem usar o token de uma conexão. Vale nas mesmas rotas
        (Bearer). Onde a rota precisa de uma conexão — enviar mensagem, criar
        card — usa a escolhida aqui, ou a padrão da empresa.
      </Typography>

      <form className={classes.form} onSubmit={criar}>
        <TextField
          className={classes.nome}
          label="Nome do token"
          placeholder="Site, n8n, BI…"
          variant="outlined"
          size="small"
          value={nome}
          onChange={e => setNome(e.target.value)}
          inputProps={{ maxLength: 80 }}
          required
        />
        {conexoes.length > 1 && (
          <TextField
            select
            className={classes.conexao}
            label="Conexão"
            variant="outlined"
            size="small"
            value={whatsappId}
            onChange={e => setWhatsappId(e.target.value)}
            helperText="Em branco = a padrão da empresa"
          >
            <MenuItem value="">Padrão da empresa</MenuItem>
            {conexoes.map(c => (
              <MenuItem key={c.id} value={c.id}>
                {c.name}
              </MenuItem>
            ))}
          </TextField>
        )}
        <Button
          type="submit"
          variant="contained"
          color="primary"
          disabled={salvando || !nome.trim()}
        >
          Criar token
        </Button>
      </form>

      {tokenNovo && (
        <div className={classes.tokenNovo} role="alert">
          <Typography variant="body2">
            <b>Copie agora o token "{tokenNovo.name}".</b> Ele não aparece de
            novo: só o hash fica guardado.
          </Typography>
          <Typography component="div" style={{ display: "flex", alignItems: "center", marginTop: 4 }}>
            <span className={classes.tokenValor}>{tokenNovo.token}</span>
            <Tooltip title="Copiar token">
              <IconButton size="small" onClick={copiar} aria-label="Copiar token">
                <FileCopyOutlinedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Typography>
          <Button size="small" onClick={() => setTokenNovo(null)} style={{ marginTop: 4 }}>
            Já copiei
          </Button>
        </div>
      )}

      {tokens.length > 0 && (
        <Table size="small" style={{ marginTop: 16 }}>
          <TableHead>
            <TableRow>
              <TableCell>Nome</TableCell>
              <TableCell>Token</TableCell>
              <TableCell>Conexão</TableCell>
              <TableCell>Criado por</TableCell>
              <TableCell>Último uso</TableCell>
              <TableCell align="center">Revogar</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {tokens.map(t => (
              <TableRow key={t.id} className={t.revokedAt ? classes.revogado : undefined}>
                <TableCell>{t.name}</TableCell>
                <TableCell className={classes.mono}>{t.prefix}…</TableCell>
                <TableCell>{t.whatsappName || "Padrão da empresa"}</TableCell>
                <TableCell>{t.createdBy || "—"}</TableCell>
                <TableCell>
                  {t.revokedAt ? `Revogado em ${quando(t.revokedAt)}` : quando(t.lastUsedAt)}
                </TableCell>
                <TableCell align="center">
                  {!t.revokedAt && (
                    <Tooltip title="Revogar este token">
                      <IconButton
                        size="small"
                        onClick={() => setARevogar(t)}
                        aria-label={`Revogar o token ${t.name}`}
                      >
                        <BlockOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <ConfirmationModal
        title={aRevogar ? `Revogar o token "${aRevogar.name}"?` : ""}
        open={!!aRevogar}
        onClose={() => setARevogar(null)}
        onConfirm={revogar}
      >
        Toda integração que usa este token passa a receber 401 na hora. Não
        tem como desfazer — crie outro se precisar.
      </ConfirmationModal>
    </Paper>
  );
};

export default ApiTokensCard;
