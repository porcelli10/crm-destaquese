import React, { useState } from "react";
import axios from "axios";
import {
  Button,
  CircularProgress,
  Grid,
  TextField,
  Typography
} from "@material-ui/core";
import { makeStyles } from "@material-ui/core/styles";

/*
 * O testador das chamadas de API, na tela de documentação.
 *
 * ## Um componente, e não um formulário por endpoint
 *
 * A página tinha três formulários Formik quase idênticos (envio de texto, de
 * mídia e "adicionar tag"), ~60 linhas de JSX cada, e mais seis endpoints
 * documentados **sem teste nenhum**. Escrever os seis à mão seria repetir a
 * mesma tela seis vezes — e, como sempre, elas divergiriam: uma mostraria o
 * motivo do erro e outra não, uma limparia o formulário e outra não.
 *
 * Aqui o endpoint é um DESCRITOR (método, caminho, campos) e a tela é uma só.
 *
 * ## Mostra a RESPOSTA, e não um "sucesso"
 *
 * Os formulários antigos só davam um toast verde. Para `POST /api/messages/send`
 * isso quase basta — o teste real é o celular apitar. Mas metade das chamadas
 * desta página é de LEITURA (`kanban/lead`, `products/search`,
 * `reports/summary`), e nelas a resposta É o resultado: um toast dizendo
 * "sucesso" não responde nada de "o que a API devolve para o meu n8n?".
 *
 * O erro também vai à vista, com status e corpo. As mensagens de 400 destas
 * rotas foram escritas para serem LIDAS ("periodo inválido: use hoje, ontem,
 * 7d..."), e um toast de dois segundos as joga fora.
 *
 * ## Mostra a URL que foi chamada de verdade
 *
 * É ela que a pessoa copia para o n8n, para o `curl` ou para o prompt do
 * agente. Montá-la à mão a partir da documentação é onde o erro de digitação
 * acontece.
 */

const useStyles = makeStyles(theme => ({
  caixa: {
    padding: theme.spacing(2),
    background: theme.palette.superficie2,
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 4
  },
  // O JSON não pode empurrar a página para o lado: ele rola dentro da própria
  // caixa. Mesma regra das tabelas largas do resto do sistema.
  resposta: {
    marginTop: theme.spacing(2),
    padding: theme.spacing(1.5),
    background: theme.palette.superficie,
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 4,
    maxHeight: 320,
    overflow: "auto"
  },
  mono: {
    margin: 0,
    fontFamily: "monospace",
    fontSize: 12,
    lineHeight: 1.5,
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    color: theme.palette.tinta
  },
  url: {
    fontFamily: "monospace",
    fontSize: 11,
    wordBreak: "break-all",
    color: theme.palette.tintaSuave
  },
  ok: { color: theme.palette.success.main, fontWeight: 700 },
  falhou: { color: theme.palette.error.main, fontWeight: 700 },
  direita: { textAlign: "right" }
}));

const base = () => process.env.REACT_APP_BACKEND_URL;

/** Campos preenchidos viram query string; os vazios não entram. */
const queryString = valores => {
  const partes = Object.entries(valores)
    .filter(([, v]) => String(v ?? "").trim() !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  return partes.length ? `?${partes.join("&")}` : "";
};

const ApiTester = ({
  method = "POST",
  path,
  fields = [],
  /** true = uma caixa de JSON cru no lugar dos campos (corpos aninhados). */
  json = false,
  jsonExemplo = "",
  token,
  onToken
}) => {
  const classes = useStyles();
  const [valores, setValores] = useState({});
  const [corpo, setCorpo] = useState(jsonExemplo);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState(null);

  const preenchido = (nome, valor) =>
    setValores(atual => ({ ...atual, [nome]: valor }));

  const enviar = async () => {
    setEnviando(true);
    setResultado(null);

    const ehGet = method === "GET";
    const url = base() + path + (ehGet ? queryString(valores) : "");

    let data;
    if (!ehGet) {
      if (json) {
        try {
          data = JSON.parse(corpo);
        } catch (e) {
          // JSON inválido é erro DE QUEM DIGITOU, e não vale gastar uma
          // requisição para o servidor dizer a mesma coisa pior.
          setResultado({
            url,
            status: "JSON inválido",
            erro: true,
            corpo: e.message
          });
          setEnviando(false);
          return;
        }
      } else {
        data = Object.fromEntries(
          Object.entries(valores).filter(
            ([, v]) => String(v ?? "").trim() !== ""
          )
        );
      }
    }

    try {
      // `axios` direto, e NÃO o `services/api` do painel: estas rotas
      // autenticam pelo token da CONEXÃO, não pelo JWT do usuário logado. O
      // interceptor do `api` mandaria o token errado e ainda tentaria renovar
      // a sessão ao levar 401.
      const r = await axios.request({
        url,
        method,
        data,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        }
      });
      setResultado({ url, status: r.status, erro: false, corpo: r.data });
    } catch (err) {
      // Sem `err.response` a requisição nem chegou (rede, CORS, backend fora).
      // Dizer "erro 0" ali seria inventar um código que o servidor não deu.
      setResultado({
        url,
        status: err?.response?.status ?? "sem resposta",
        erro: true,
        corpo: err?.response?.data ?? err?.message ?? "falha na requisição"
      });
    } finally {
      setEnviando(false);
    }
  };

  const podeEnviar =
    String(token || "").trim() !== "" &&
    fields.filter(f => f.required).every(f => String(valores[f.name] ?? "").trim() !== "");

  return (
    <div className={classes.caixa}>
      <Grid container spacing={2}>
        <Grid item xs={12}>
          <TextField
            label="Token da conexão"
            value={token}
            onChange={e => onToken(e.target.value)}
            variant="outlined"
            margin="dense"
            fullWidth
            required
            // O token é o mesmo para todos os testes da página: preencher aqui
            // preenche os outros. Sem isso, experimentar as nove chamadas
            // significaria colar 36 caracteres nove vezes — e quem faz isso
            // uma vez não faz duas.
            helperText="Vale para todos os testes desta página"
          />
        </Grid>

        {json ? (
          <Grid item xs={12}>
            <TextField
              label="Corpo (JSON)"
              value={corpo}
              onChange={e => setCorpo(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              multiline
              rows={4}
              helperText="Campos aninhados — mande o JSON como ele vai no corpo"
            />
          </Grid>
        ) : (
          fields.map(f => (
            <Grid item xs={12} md={f.largura || 6} key={f.name}>
              <TextField
                label={f.label}
                value={valores[f.name] ?? ""}
                onChange={e => preenchido(f.name, e.target.value)}
                variant="outlined"
                margin="dense"
                fullWidth
                required={Boolean(f.required)}
                placeholder={f.placeholder}
                helperText={f.ajuda}
              />
            </Grid>
          ))
        )}

        <Grid item xs={12} className={classes.direita}>
          <Button
            color="primary"
            variant="contained"
            onClick={enviar}
            disabled={enviando || !podeEnviar}
          >
            {enviando ? <CircularProgress size={24} /> : "Testar"}
          </Button>
        </Grid>
      </Grid>

      {resultado && (
        <div className={classes.resposta}>
          <Typography component="div" className={classes.url}>
            {method} {resultado.url}
          </Typography>
          <Typography component="div" style={{ marginTop: 6, marginBottom: 6 }}>
            <span className={resultado.erro ? classes.falhou : classes.ok}>
              {resultado.erro ? "Falhou" : "OK"} — {resultado.status}
            </span>
          </Typography>
          <pre className={classes.mono}>
            {typeof resultado.corpo === "string"
              ? resultado.corpo
              : JSON.stringify(resultado.corpo, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
};

export default ApiTester;
