import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Grid from "@material-ui/core/Grid";
import Box from "@material-ui/core/Box";
import Typography from "@material-ui/core/Typography";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import MenuItem from "@material-ui/core/MenuItem";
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
  // Fundo claro fixo, tinta fixa junto (ver o modal do InforOS).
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
  acoes: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "center",
    marginTop: theme.spacing(1),
  },
}));

const VAZIO = {
  baseUrl: "",
  accessToken: "",
  active: true,
  cadastrarLeads: false,
  abrirOs: false,
  osSituacaoInicialId: "",
  osVendedorId: "",
};

/**
 * A conta do GestãoClick da loja: o agente consulta as O.S. de lá e, se a
 * loja quiser, todo lead novo vira cliente no cadastro dela.
 *
 * O secret nunca volta do servidor (`hasSecret`); em branco mantém o guardado.
 */
const GestaoClickIntegrationPanel = ({ onMudou }) => {
  const classes = useStyles();

  const [dados, setDados] = useState(VAZIO);
  const [secret, setSecret] = useState("");
  const [temSecret, setTemSecret] = useState(false);
  const [basePadrao, setBasePadrao] = useState("");
  const [diagnostico, setDiagnostico] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  // Situações de O.S. e funcionários da loja, lidos do GestãoClick para os
  // seletores. Só quando o recurso está ligado: é uma ida à API dele.
  const [opcoes, setOpcoes] = useState(null);

  useEffect(() => {
    if (!dados.abrirOs || !temSecret || opcoes) return;
    (async () => {
      try {
        const { data } = await api.get("/gestaoclick-integration/opcoes");
        setOpcoes(data);
      } catch (err) {
        toastError(err);
      }
    })();
  }, [dados.abrirOs, temSecret, opcoes]);

  const aplicar = (i) => {
    if (i) {
      setDados({
        baseUrl: i.baseUrl || "",
        accessToken: i.accessToken || "",
        active: i.active !== false,
        cadastrarLeads: Boolean(i.cadastrarLeads),
        abrirOs: Boolean(i.abrirOs),
        osSituacaoInicialId: i.osSituacaoInicialId || "",
        osVendedorId: i.osVendedorId || "",
      });
      setTemSecret(Boolean(i.hasSecret));
      setDiagnostico({ erro: i.lastError, em: i.lastCheckedAt });
    } else {
      setDados(VAZIO);
      setTemSecret(false);
      setDiagnostico(null);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get("/gestaoclick-integration");
        setBasePadrao(data.basePadrao || "");
        aplicar(data.integracao);
      } catch (err) {
        toastError(err);
      }
    })();
  }, []);

  const mudar = (campo) => (e) => {
    const valor =
      e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setDados((atual) => ({ ...atual, [campo]: valor }));
    setResultado(null);
  };

  const salvar = async () => {
    setSalvando(true);
    try {
      const { data } = await api.put("/gestaoclick-integration", {
        ...dados,
        baseUrl: dados.baseUrl || undefined,
        // Em branco = mantém o guardado.
        secretToken: secret || undefined,
      });
      aplicar(data);
      setSecret("");
      toast.success("GestãoClick salvo.");
      if (onMudou) onMudou();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  // Lê um cliente e uma O.S. — não escreve nada no GestãoClick.
  const testar = async () => {
    setTestando(true);
    setResultado(null);
    try {
      const { data } = await api.post("/gestaoclick-integration/test");
      setResultado(data);
    } catch (err) {
      toastError(err);
    } finally {
      setTestando(false);
    }
  };

  const desconectar = async () => {
    if (
      !window.confirm(
        "Desconectar o GestãoClick? O agente para de consultar O.S. lá e nenhum lead novo é cadastrado."
      )
    ) {
      return;
    }
    try {
      await api.delete("/gestaoclick-integration");
      aplicar(null);
      setSecret("");
      setResultado(null);
      toast.success("GestãoClick desconectado.");
      if (onMudou) onMudou();
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <>
      <Typography className={classes.legenda} component="div">
        Gere os tokens no GestãoClick em <strong>Configurações › Integrações ›
        API</strong> e cole aqui.
      </Typography>

      {diagnostico?.erro && <div className={classes.erro}>{diagnostico.erro}</div>}

      {resultado && (
        <div className={resultado.ok ? classes.ok : classes.erro}>
          {resultado.ok
            ? `Conectado. A loja tem ${resultado.clientes} clientes e ${resultado.ordens} O.S. no GestãoClick.`
            : resultado.erro}
        </div>
      )}

      <Grid container spacing={2}>
        <Grid item xs={12} sm={6}>
          <TextField
            fullWidth
            variant="outlined"
            size="small"
            label="access-token"
            value={dados.accessToken}
            onChange={mudar("accessToken")}
            // Sem isto o navegador trata o par como usuário/senha e preenche
            // sozinho com o login do CRM (20/10: o secret da Rei do Celular
            // virou uma senha de 7 caracteres ao salvar outra opção).
            inputProps={{ autoComplete: "off", "data-lpignore": "true" }}
          />
        </Grid>
        <Grid item xs={12} sm={6}>
          <TextField
            fullWidth
            type="password"
            variant="outlined"
            size="small"
            label={
              temSecret
                ? "secret-access-token — em branco mantém"
                : "secret-access-token"
            }
            placeholder={temSecret ? "••••••••" : ""}
            value={secret}
            inputProps={{ autoComplete: "new-password", "data-lpignore": "true" }}
            onChange={(e) => {
              setSecret(e.target.value);
              setResultado(null);
            }}
          />
        </Grid>
        <Grid item xs={12}>
          <TextField
            fullWidth
            variant="outlined"
            size="small"
            label="Endereço da API"
            placeholder={basePadrao}
            helperText={`Em branco usa ${basePadrao}. Só mude se o GestãoClick indicar outro.`}
            value={dados.baseUrl}
            onChange={mudar("baseUrl")}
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
            label="Deixar o agente consultar O.S. no GestãoClick"
          />
          <FormControlLabel
            control={
              <Switch
                color="primary"
                checked={dados.cadastrarLeads}
                onChange={mudar("cadastrarLeads")}
              />
            }
            label="Cadastrar todo lead novo como cliente no GestãoClick"
          />
          <Typography className={classes.legenda} component="div" style={{ marginBottom: 0 }}>
            Entra com nome e celular, assim que o lead escreve pela primeira
            vez. Se ele já for cliente lá (mesmo telefone), não cria outro. Lead
            que chega sem nome é cadastrado quando o agente descobre o nome.
          </Typography>
        </Grid>
        <Grid item xs={12}>
          <FormControlLabel
            control={
              <Switch
                color="primary"
                checked={dados.abrirOs}
                onChange={mudar("abrirOs")}
                disabled={!temSecret}
              />
            }
            label="Deixar o agente cadastrar o cliente e abrir a O.S. no GestãoClick"
          />
          <Typography className={classes.legenda} component="div" style={{ marginBottom: 8 }}>
            O agente abre a O.S. com o aparelho e o defeito que o cliente
            contou, no cadastro do telefone da conversa (se ainda não houver
            cadastro, ele cria com o nome que o cliente disse). Uma O.S. por
            telefone a cada 2 horas: se a conversa se repetir, ele informa a
            mesma. No painel do agente, ligue também a opção de abrir O.S.
          </Typography>
        </Grid>
        {dados.abrirOs && (
          <>
            <Grid item xs={12} sm={6}>
              <TextField
                select
                fullWidth
                variant="outlined"
                size="small"
                label="Situação em que a O.S. nasce"
                value={dados.osSituacaoInicialId}
                onChange={mudar("osSituacaoInicialId")}
                helperText={opcoes ? "" : "Carregando do GestãoClick…"}
              >
                {(opcoes?.situacoes || []).map((o) => (
                  <MenuItem key={o.id} value={o.id}>
                    {/* A loja pode ter várias com o mesmo nome; o id desempata. */}
                    {o.nome} ({o.id})
                  </MenuItem>
                ))}
              </TextField>
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                select
                fullWidth
                variant="outlined"
                size="small"
                label="Vendedor da O.S. (opcional)"
                value={dados.osVendedorId}
                onChange={mudar("osVendedorId")}
              >
                <MenuItem value="">Nenhum</MenuItem>
                {(opcoes?.funcionarios || []).map((o) => (
                  <MenuItem key={o.id} value={o.id}>
                    {o.nome}
                  </MenuItem>
                ))}
              </TextField>
            </Grid>
          </>
        )}
      </Grid>

      <Box className={classes.acoes}>
        {temSecret && (
          <Button onClick={desconectar} color="secondary" size="small">
            Desconectar
          </Button>
        )}
        <Box flexGrow={1} />
        <ButtonWithSpinner
          loading={testando}
          onClick={testar}
          color="primary"
          variant="outlined"
          disabled={!temSecret}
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
      </Box>
    </>
  );
};

export default GestaoClickIntegrationPanel;
