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
import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import Select from "@material-ui/core/Select";
import MenuItem from "@material-ui/core/MenuItem";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ButtonWithSpinner from "../ButtonWithSpinner";
import GestaoClickIntegrationPanel from "../GestaoClickIntegrationPanel";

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
  /*
   * Onde o agente procura a O.S.: as do CRM ou o InforOS. É a escolha da
   * empresa (`Settings.consultaDeOsPeloAgente`), gravada na hora ao trocar o
   * seletor — não depende do Salvar do formulário do InforOS, que é outra
   * coisa (a credencial). `padrao` é o que vale quando ninguém escolheu:
   * InforOS se a integração está ativa, CRM caso contrário.
   */
  const [fonte, setFonte] = useState(null);

  const carregarFonte = async () => {
    try {
      const { data } = await api.get("/os-consulta/fonte");
      setFonte(data);
    } catch (err) {
      toastError(err);
    }
  };

  const escolherFonte = async (valor) => {
    try {
      const { data } = await api.put("/os-consulta/fonte", { fonte: valor });
      setFonte(data);
      toast.success(
        data.fonte === "inforos"
          ? "O agente passa a consultar as O.S. no InforOS."
          : data.fonte === "gestaoclick"
          ? "O agente passa a consultar as O.S. no GestãoClick."
          : "O agente passa a consultar as O.S. criadas no CRM."
      );
    } catch (err) {
      toastError(err);
    }
  };

  useEffect(() => {
    if (!open) return;

    carregarFonte();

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
      // Ligar/desligar a integração muda o PADRÃO da fonte.
      carregarFonte();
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
      carregarFonte();
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>Consulta de O.S. pelo agente</DialogTitle>

      <DialogContent dividers>
        <Typography className={classes.legenda} component="div">
          Quando o cliente perguntar "como está a O.S. 12?", o agente de IA
          consulta e responde. Escolha ONDE ele procura.
          <br />
          <strong>A O.S. só é devolvida ao próprio dono</strong> — o telefone de
          quem pergunta é conferido contra o cadastro dela, nos dois sistemas.
        </Typography>

        {/*
          A escolha por empresa. `crm` = as O.S. desta tela; `inforos` = o
          sistema externo da loja. Sem escolha vale o padrão: InforOS onde a
          integração está ativa (hoje só a RaphaTech), CRM no resto — assim
          ninguém muda de comportamento sem pedir.
        */}
        <Box mb={2}>
          <FormControl variant="outlined" size="small" fullWidth>
            <InputLabel>Onde o agente procura a O.S.</InputLabel>
            <Select
              label="Onde o agente procura a O.S."
              value={fonte?.fonte || "crm"}
              onChange={(e) => escolherFonte(e.target.value)}
              disabled={!fonte}
            >
              <MenuItem value="crm">Ordens de serviço do CRM (esta tela)</MenuItem>
              <MenuItem value="inforos">InforOS — sistema externo da loja</MenuItem>
              <MenuItem value="gestaoclick">GestãoClick — sistema externo da loja</MenuItem>
            </Select>
          </FormControl>
          {fonte && (
            <Typography className={classes.legenda} component="div" style={{ marginTop: 6, marginBottom: 0 }}>
              {fonte.escolhida
                ? "Escolha gravada para esta empresa."
                : `Padrão desta empresa (${
                    fonte.padrao === "inforos"
                      ? "o InforOS está conectado"
                      : fonte.padrao === "gestaoclick"
                      ? "o GestãoClick está conectado"
                      : "nenhum sistema externo conectado"
                  }). `}
              {fonte.escolhida && (
                <Button size="small" color="primary" onClick={() => escolherFonte(null)} style={{ textTransform: "none", padding: 0, marginLeft: 6 }}>
                  voltar ao padrão
                </Button>
              )}
            </Typography>
          )}
        </Box>

        {fonte?.fonte === "gestaoclick" ? (
          <GestaoClickIntegrationPanel onMudou={carregarFonte} />
        ) : (fonte?.fonte || "crm") === "crm" ? (
          <Typography className={classes.legenda} component="div">
            O agente consulta as O.S. criadas aqui no CRM — nada a configurar.
            Ele encontra a O.S. pelo contato amarrado a ela ou pelo telefone
            digitado no cadastro, e pode mandar o link de acompanhamento.
          </Typography>
        ) : (
        <>
        <Typography className={classes.legenda} component="div">
          Conecte a conta do InforOS da loja. O InforOS não tem API pública:
          o CRM entra com o login da loja no painel dele.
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
        </>
        )}

        <Box mt={2}>
          <Typography className={classes.legenda} component="div">
            <strong>O que o cliente pode ver</strong>
            <br />
            Número, situação, equipamento, defeito relatado, data de entrada,
            prazo, conclusão e valor. O laudo técnico, as anotações internas e
            os custos da loja não saem.
          </Typography>
        </Box>
      </DialogContent>

      <DialogActions>
        {/* Testar/Salvar/Desconectar são do InforOS; com o CRM como fonte não
            há credencial a gravar, e os botões só confundiriam. */}
        {(fonte?.fonte || "crm") !== "inforos" ? (
          <Button onClick={onClose} color="default">
            Fechar
          </Button>
        ) : (
        <>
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
        </>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default MaposIntegrationModal;
