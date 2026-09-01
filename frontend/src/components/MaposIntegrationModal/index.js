import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import TextField from "@material-ui/core/TextField";
import Grid from "@material-ui/core/Grid";
import Box from "@material-ui/core/Box";
import Typography from "@material-ui/core/Typography";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ButtonWithSpinner from "../ButtonWithSpinner";

const useStyles = makeStyles((theme) => ({
  legenda: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(2),
  },
  /* Blocos de status com fundo claro FIXO: por isso a tinta também é fixa.
     Herdando a cor do tema, o texto ficaria quase branco sobre pastel no modo
     escuro — o defeito já documentado em CompaniesManager e Prompts. */
  erro: {
    background: "#FDECEA",
    color: "#1A1A1A",
    border: "1px solid #F5C6C0",
    borderRadius: 6,
    padding: theme.spacing(1.5),
    fontSize: "0.8125rem",
    marginBottom: theme.spacing(2),
  },
  ok: {
    background: "#E7F5EC",
    color: "#1A1A1A",
    border: "1px solid #BFE3CC",
    borderRadius: 6,
    padding: theme.spacing(1.5),
    fontSize: "0.8125rem",
    marginBottom: theme.spacing(2),
  },
}));

const VAZIO = { baseUrl: "", email: "", active: true };

/**
 * A conexão com o InforOS (MapOS) da loja.
 *
 * Serve para o agente de IA responder "minha O.S. está pronta?" quando o
 * cliente informa o número. O InforOS não tem API pública: o que se usa é a
 * API interna do painel Vue deles, autenticada por sessão — por isso aqui se
 * pede usuário e SENHA, e não um token.
 */
const MaposIntegrationModal = ({ open, onClose }) => {
  const classes = useStyles();

  const [dados, setDados] = useState(VAZIO);
  const [senha, setSenha] = useState("");
  const [temSenha, setTemSenha] = useState(false);
  const [contaGravada, setContaGravada] = useState("");
  const [diagnostico, setDiagnostico] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);

  useEffect(() => {
    if (!open) return;

    (async () => {
      try {
        const { data } = await api.get("/mapos-integration");

        if (data.integracao) {
          setDados({
            baseUrl: data.integracao.baseUrl || "",
            email: data.integracao.email || "",
            active: data.integracao.active !== false,
          });
          setTemSenha(Boolean(data.integracao.hasPassword));
          setContaGravada(data.integracao.email || "");
          setDiagnostico({
            erro: data.integracao.lastError,
            em: data.integracao.lastCheckedAt,
          });
        } else {
          setDados(VAZIO);
          setTemSenha(false);
          setContaGravada("");
          setDiagnostico(null);
        }

        setSenha("");
        setResultado(null);
      } catch (err) {
        toastError(err);
      }
    })();
  }, [open]);

  const mudar = (campo) => (e) => {
    const valor = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setDados((atual) => ({ ...atual, [campo]: valor }));
    setResultado(null);
  };

  /*
   * A senha guardada é da CONTA gravada. Trocar o e-mail ou o endereço e
   * deixar o campo em branco preservaria a anterior, e a falha apareceria
   * depois como "login recusado" — mandando conferir uma senha que está certa,
   * só é de outro lugar. Mesma lição da conta de e-mail, em 01/09.
   */
  const credencialEDeOutraConta =
    temSenha &&
    Boolean(contaGravada) &&
    Boolean(dados.email) &&
    dados.email.trim().toLowerCase() !== contaGravada.trim().toLowerCase();

  const salvar = async () => {
    setSalvando(true);
    try {
      const { data } = await api.put("/mapos-integration", {
        ...dados,
        // Em branco = mantém a guardada. String vazia apagaria a senha.
        password: senha || undefined,
      });
      setTemSenha(Boolean(data.hasPassword));
      setContaGravada(data.email || "");
      setSenha("");
      setDiagnostico({ erro: data.lastError, em: data.lastCheckedAt });
      toast.success("InforOS conectado.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  /*
   * "Testar" faz login e pede UMA O.S. — o teste mais barato que exercita o
   * caminho inteiro sem escrever nada no sistema da loja.
   */
  const testar = async () => {
    setTestando(true);
    setResultado(null);
    try {
      const { data } = await api.post("/mapos-integration/test");
      setResultado(data);
    } catch (err) {
      toastError(err);
    } finally {
      setTestando(false);
    }
  };

  const desconectar = async () => {
    if (!window.confirm("Desconectar o InforOS? O agente para de consultar O.S.")) {
      return;
    }
    try {
      await api.delete("/mapos-integration");
      setDados(VAZIO);
      setTemSenha(false);
      setContaGravada("");
      setSenha("");
      setDiagnostico(null);
      setResultado(null);
      toast.success("InforOS desconectado.");
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>Consulta de O.S. no InforOS</DialogTitle>

      <DialogContent dividers>
        <Typography className={classes.legenda} component="div">
          Conecte a conta do InforOS da loja para o agente de IA responder o
          status da O.S. quando o cliente informar o número.
          <br />
          <strong>A O.S. só é devolvida ao próprio dono</strong> — o telefone de
          quem pergunta é conferido contra o cadastro dela.
        </Typography>

        {diagnostico?.erro && (
          <div className={classes.erro}>{diagnostico.erro}</div>
        )}

        {resultado && (
          <div className={resultado.ok ? classes.ok : classes.erro}>
            {resultado.ok
              ? `Conectado. A loja tem ${resultado.total} O.S. no sistema.`
              : resultado.erro}
          </div>
        )}

        <Grid container spacing={2}>
          <Grid item xs={12}>
            <TextField
              fullWidth
              variant="outlined"
              size="small"
              label="Endereço do sistema"
              placeholder="https://sualoja.inforos.online"
              helperText="O mesmo endereço que a loja usa para entrar. Pode colar a URL da tela de login."
              value={dados.baseUrl}
              onChange={mudar("baseUrl")}
            />
          </Grid>

          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              variant="outlined"
              size="small"
              label="E-mail de acesso"
              value={dados.email}
              onChange={mudar("email")}
            />
          </Grid>

          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              type="password"
              variant="outlined"
              size="small"
              label={
                credencialEDeOutraConta
                  ? "Senha (da conta nova)"
                  : temSenha
                  ? "Senha — em branco mantém a atual"
                  : "Senha"
              }
              placeholder={temSenha && !credencialEDeOutraConta ? "••••••••" : ""}
              error={credencialEDeOutraConta && !senha}
              helperText={
                credencialEDeOutraConta
                  ? `A guardada é de ${contaGravada}.`
                  : undefined
              }
              value={senha}
              onChange={(e) => {
                setSenha(e.target.value);
                setResultado(null);
              }}
            />
          </Grid>

          <Grid item xs={12}>
            <FormControlLabel
              control={
                <Switch
                  color="primary"
                  checked={dados.active}
                  onChange={mudar("active")}
                />
              }
              label="Deixar o agente consultar O.S. neste sistema"
            />
          </Grid>
        </Grid>

        <Box mt={2}>
          <Typography className={classes.legenda} component="div">
            <strong>O que o cliente pode ver</strong>
            <br />
            Número, situação, equipamento, data de entrada, prazo, conclusão e
            valor. O laudo técnico, as anotações internas e os custos da loja
            não saem.
          </Typography>
        </Box>
      </DialogContent>

      <DialogActions>
        {temSenha && (
          <Button onClick={desconectar} color="secondary">
            Desconectar
          </Button>
        )}
        <Box flexGrow={1} />
        <Button onClick={onClose} color="default">
          Fechar
        </Button>
        <ButtonWithSpinner
          loading={testando}
          onClick={testar}
          color="primary"
          variant="outlined"
          disabled={!temSenha && !senha}
        >
          Testar
        </ButtonWithSpinner>
        <ButtonWithSpinner
          loading={salvando}
          onClick={salvar}
          color="primary"
          variant="contained"
        >
          Salvar
        </ButtonWithSpinner>
      </DialogActions>
    </Dialog>
  );
};

export default MaposIntegrationModal;
