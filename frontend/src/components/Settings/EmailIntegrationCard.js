import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";

import Box from "@material-ui/core/Box";
import Divider from "@material-ui/core/Divider";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Grid from "@material-ui/core/Grid";
import MenuItem from "@material-ui/core/MenuItem";
import Switch from "@material-ui/core/Switch";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import Button from "@material-ui/core/Button";
import OpenInNewOutlinedIcon from "@material-ui/icons/OpenInNewOutlined";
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
  passoAPasso: {
    marginTop: theme.spacing(0.5),
    marginBottom: theme.spacing(1),
  },
  dica: {
    fontSize: "0.75rem",
    lineHeight: 1.6,
    color: theme.palette.tintaSuave,
    margin: 0,
    paddingLeft: theme.spacing(2),
  },
  divisor: {
    margin: theme.spacing(3, 0, 2),
  },
  /*
   * Bloco de status com fundo claro FIXO: por isso a tinta também é fixa.
   * Herdando a cor do tema, o texto ficaria quase branco sobre pastel no modo
   * escuro — o defeito já documentado em CompaniesManager e Prompts.
   */
  erro: {
    background: "#FDECEA",
    color: "#1A1A1A",
    border: "1px solid #F5C6C0",
    borderRadius: 6,
    padding: theme.spacing(1.5),
    fontSize: "0.8125rem",
    lineHeight: 1.5,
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
  /* Credencial boa, mas com algo que ainda vai impedir a entrega. */
  aviso: {
    background: "#FFF4E5",
    color: "#1A1A1A",
    border: "1px solid #FFD9A0",
    borderRadius: 6,
    padding: theme.spacing(1.5),
    fontSize: "0.8125rem",
    lineHeight: 1.6,
    marginBottom: theme.spacing(2),
  },
  acoes: {
    display: "flex",
    gap: theme.spacing(1),
    marginTop: theme.spacing(2),
    flexWrap: "wrap",
  },
}));

/**
 * O provedor decide o formulário.
 *
 * A lista de campos vem do CATÁLOGO do servidor (`provedores[].campos`), não de
 * um `if` aqui: acrescentar provedor é uma entrada lá, e uma tela que decidisse
 * sozinha ficaria para trás no dia em que isso acontecesse.
 */
const temCampo = (provedor, campo) =>
  Array.isArray(provedor?.campos) ? provedor.campos.includes(campo) : true;

const VAZIO = {
  /*
   * Abre no Gmail porque é o que a maioria das lojas daqui usa — e porque um
   * endereço @gmail.com só pode ser enviado pelos servidores do Google. Abrir
   * no Resend convidava justamente à configuração que não funciona: foi assim
   * que as duas integrações que existiam em 2026-08-31 acabaram em Resend com
   * remetente @gmail.com, recusadas por domínio não verificado.
   */
  provider: "gmail",
  host: "",
  port: "",
  secure: false,
  username: "",
  fromEmail: "",
  fromName: "",
  replyTo: "",
  active: true,
};

/**
 * A conta de e-mail da empresa (BYOA).
 *
 * A senha **nunca volta do servidor** — o que chega é `hasPassword`. Por isso o
 * campo nasce vazio mesmo com integração salva, e deixá-lo em branco preserva
 * a que está guardada. É a mesma mecânica do token do SMS e do Minha Loja
 * Conectada.
 */
const EmailIntegrationCard = () => {
  const classes = useStyles();

  const [dados, setDados] = useState(VAZIO);
  const [temSenha, setTemSenha] = useState(false);
  /*
   * De QUEM é a credencial guardada.
   *
   * A senha de app do Gmail é emitida por conta, então "em branco mantém a
   * atual" deixa de ser verdade no instante em que a pessoa digita outro
   * endereço — e é justamente aí que ela precisa saber. Sem isto o rótulo
   * promete o que o servidor vai recusar.
   */
  const [contaGravada, setContaGravada] = useState("");
  const [senha, setSenha] = useState("");
  const [provedores, setProvedores] = useState([]);
  const [diagnostico, setDiagnostico] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  const [resultadoDoTeste, setResultadoDoTeste] = useState(null);

  useEffect(() => {
    const buscar = async () => {
      try {
        const { data } = await api.get("/email-integration");

        setProvedores(data.provedores || []);

        if (data.integracao) {
          setDados({
            provider: data.integracao.provider || "smtp",
            host: data.integracao.host || "",
            port: data.integracao.port || "",
            secure: Boolean(data.integracao.secure),
            username: data.integracao.username || "",
            fromEmail: data.integracao.fromEmail || "",
            fromName: data.integracao.fromName || "",
            replyTo: data.integracao.replyTo || "",
            active: data.integracao.active !== false,
          });
          setTemSenha(Boolean(data.integracao.hasPassword));
          setContaGravada(data.integracao.username || "");
          setDiagnostico({
            erro: data.integracao.lastError,
            em: data.integracao.lastCheckedAt,
          });
        }
      } catch (err) {
        toastError(err);
      } finally {
        setCarregando(false);
      }
    };

    buscar();
  }, []);

  const mudar = (campo) => (e) => {
    const valor =
      e.target.type === "checkbox" ? e.target.checked : e.target.value;

    setDados((atual) => ({ ...atual, [campo]: valor }));
    // Mexeu na configuração: o resultado do teste anterior deixou de valer.
    setResultadoDoTeste(null);
  };

  const salvar = async () => {
    setSalvando(true);

    try {
      const { data } = await api.put("/email-integration", {
        ...dados,
        // Em branco = mantém a guardada. Mandar string vazia apagaria a senha.
        password: senha || undefined,
      });

      setTemSenha(Boolean(data.hasPassword));
      setContaGravada(data.username || "");
      setSenha("");
      setDiagnostico({ erro: data.lastError, em: data.lastCheckedAt });
      toast.success("Conta de e-mail salva.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  /*
   * O teste é sobre o que está NA TELA, não sobre o que está salvo: quem está
   * conferindo antes de trocar precisa saber se a credencial NOVA funciona.
   * O servidor não carimba o diagnóstico nesse caso, justamente para não
   * marcar erro numa integração que está funcionando.
   */
  const testar = async () => {
    setTestando(true);
    setResultadoDoTeste(null);

    try {
      const { data } = await api.post("/email-integration/test", {
        ...dados,
        password: senha || undefined,
      });

      setResultadoDoTeste(data);
    } catch (err) {
      toastError(err);
    } finally {
      setTestando(false);
    }
  };

  const remover = async () => {
    if (
      !window.confirm(
        "Desconectar a conta de e-mail? As cobranças e felicitações deixam de sair por e-mail."
      )
    ) {
      return;
    }

    try {
      await api.delete("/email-integration");
      setDados(VAZIO);
      setTemSenha(false);
      setContaGravada("");
      setSenha("");
      setDiagnostico(null);
      setResultadoDoTeste(null);
      toast.success("Conta de e-mail desconectada.");
    } catch (err) {
      toastError(err);
    }
  };

  if (carregando) return null;

  /*
   * A credencial guardada pertence ao par (provedor, conta) — a mesma régua do
   * servidor. Mudou um dos dois, ela não serve mais, e o campo deixa de ser
   * opcional.
   */
  const credencialEDeOutraConta =
    temSenha &&
    Boolean(contaGravada) &&
    Boolean(dados.username) &&
    dados.username.trim().toLowerCase() !== contaGravada.trim().toLowerCase();

  const escolhido = provedores.find((p) => p.key === dados.provider);

  /*
   * Para onde o botão leva.
   *
   * Quem sabe é o CATÁLOGO, no servidor — nem o endereço nem o rótulo estão
   * escritos aqui. Provedor sem `site` (o SMTP genérico) simplesmente não
   * ganha botão: não existe uma página única para "o provedor de e-mail da
   * sua hospedagem", e um botão que abre a página errada é pior que nenhum.
   *
   * Com o endereço já digitado, vale a variante que passa pelo seletor de
   * conta — ver `siteComConta` no catálogo. Sem ele, o link puro.
   */
  const conta = (dados.username || "").trim();

  const linkDoProvedor =
    escolhido?.siteComConta && conta
      ? escolhido.siteComConta.replace("{conta}", encodeURIComponent(conta))
      : escolhido?.site || "";
  const ehChave = dados.provider === "resend";
  const ehGmail = dados.provider === "gmail";

  return (
    <Box>
      <Typography className={classes.legenda}>
        A conta de e-mail é <strong>sua</strong>: você contrata o provedor e paga
        direto a ele, e o CRM só envia usando essa credencial. É o mesmo modelo
        do SMS — e aqui ele importa mais, porque reputação de envio é por
        domínio: o e-mail sai do seu endereço, não de um endereço genérico que o
        seu cliente não reconhece.
      </Typography>

      {diagnostico?.erro && (
        <div className={classes.erro}>
          <strong>A última tentativa falhou:</strong> {diagnostico.erro}
        </div>
      )}

      <Grid container spacing={2}>
        <Grid item xs={12} sm={4}>
          <TextField
            select
            fullWidth
            variant="outlined"
            size="small"
            label="Provedor"
            value={dados.provider}
            onChange={mudar("provider")}
          >
            {provedores.map((p) => (
              <MenuItem key={p.key} value={p.key}>
                {p.label}
              </MenuItem>
            ))}
          </TextField>
        </Grid>

        {temCampo(escolhido, "servidor") && (
          <>
            <Grid item xs={12} sm={5}>
              <TextField
                fullWidth
                variant="outlined"
                size="small"
                label="Servidor (SMTP)"
                placeholder="smtp.gmail.com"
                value={dados.host}
                onChange={mudar("host")}
              />
            </Grid>

            <Grid item xs={6} sm={3}>
              <TextField
                fullWidth
                variant="outlined"
                size="small"
                label="Porta"
                placeholder={dados.secure ? "465" : "587"}
                value={dados.port}
                onChange={mudar("port")}
              />
            </Grid>

            <Grid item xs={12}>
              <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={dados.secure}
                    onChange={mudar("secure")}
                  />
                }
                label="Conexão SSL direta (porta 465). Desligado usa STARTTLS (porta 587)."
              />
            </Grid>
          </>
        )}

        {temCampo(escolhido, "usuario") && (
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              variant="outlined"
              size="small"
              label={ehGmail ? "Seu endereço Gmail" : "Usuário"}
              placeholder={
                ehGmail ? "sualoja@gmail.com" : "financeiro@sualoja.com.br"
              }
              value={dados.username}
              onChange={mudar("username")}
            />
          </Grid>
        )}

        <Grid item xs={12} sm={6}>
          <TextField
            fullWidth
            /*
              Chave de API não é `type="password"`: ela é longa, colada do
              painel do provedor, e esconder o texto impede a pessoa de ver que
              colou a chave errada — sem nenhum ganho, já que não é uma senha
              que alguém reusa em outro lugar.
            */
            type={ehChave ? "text" : "password"}
            variant="outlined"
            size="small"
            label={
              (() => {
                /*
                 * "Senha" no Gmail manda a pessoa digitar a senha da conta,
                 * que o Google recusa por SMTP desde que desligou o acesso de
                 * app menos seguro — e o 535 que volta não diz isso.
                 */
                const nome = ehChave
                  ? "Chave de API"
                  : ehGmail
                  ? "Senha de app (16 caracteres)"
                  : "Senha";
                if (credencialEDeOutraConta) return `${nome} (da conta nova)`;
                return temSenha ? `${nome} — em branco mantém a atual` : nome;
              })()
            }
            placeholder={
              credencialEDeOutraConta
                ? ehGmail
                  ? "abcd efgh ijkl mnop"
                  : ""
                : temSenha
                ? "••••••••"
                : ehChave
                ? "re_..."
                : ehGmail
                ? "abcd efgh ijkl mnop"
                : ""
            }
            error={credencialEDeOutraConta && !senha}
            helperText={
              credencialEDeOutraConta
                ? `A guardada é de ${contaGravada}${
                    ehGmail
                      ? " — a senha de app vale só para a conta que a emitiu."
                      : "."
                  }`
                : undefined
            }
            value={senha}
            onChange={(e) => {
              setSenha(e.target.value);
              setResultadoDoTeste(null);
            }}
          />
        </Grid>

        {/*
          O remetente é campo de CATÁLOGO como os outros. O preset do Gmail não
          o pede: o Google reescreve o `From` que não bate com a conta
          autenticada, então oferecer o campo ali aceitaria um endereço que a
          loja veria na configuração e o cliente nunca receberia.
        */}
        {temCampo(escolhido, "remetente") && (
          <Grid item xs={12} sm={6}>
            <TextField
              fullWidth
              variant="outlined"
              size="small"
              label="Enviar como (endereço)"
              placeholder="financeiro@sualoja.com.br"
              helperText="Em branco, usa o usuário acima."
              value={dados.fromEmail}
              onChange={mudar("fromEmail")}
            />
          </Grid>
        )}

        <Grid item xs={12} sm={6}>
          <TextField
            fullWidth
            variant="outlined"
            size="small"
            label="Nome que aparece"
            placeholder="Sua Loja — Financeiro"
            value={dados.fromName}
            onChange={mudar("fromName")}
          />
        </Grid>

        <Grid item xs={12} sm={6}>
          <TextField
            fullWidth
            variant="outlined"
            size="small"
            label="Responder para"
            placeholder="atendimento@sualoja.com.br"
            helperText="Para onde vai a resposta do cliente."
            value={dados.replyTo}
            onChange={mudar("replyTo")}
          />
        </Grid>

        <Grid item xs={12} sm={6}>
          <FormControlLabel
            control={
              <Switch
                color="primary"
                checked={dados.active}
                onChange={mudar("active")}
              />
            }
            label="Enviar e-mails por esta conta"
          />
        </Grid>
      </Grid>

      {(escolhido?.dicas?.length > 0 ||
        escolhido?.ondeAchar ||
        linkDoProvedor) && (
        <Box mt={2}>
          <Typography className={classes.legenda} component="div">
            <strong>Onde achar esses dados</strong>
            {escolhido?.ondeAchar && (
              <div className={classes.passoAPasso}>{escolhido.ondeAchar}</div>
            )}
            {escolhido?.dicas?.length > 0 && (
              <ul className={classes.dica}>
                {escolhido.dicas.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
          </Typography>

          {linkDoProvedor && (
            <Button
              size="small"
              variant="outlined"
              color="primary"
              startIcon={<OpenInNewOutlinedIcon />}
              href={linkDoProvedor}
              target="_blank"
              /*
                `noopener` não é zelo: sem ele a página aberta recebe uma
                referência ao painel por `window.opener` e pode navegá-lo
                para outro lugar. É uma aba de sessão logada.
              */
              rel="noopener noreferrer"
            >
              {escolhido.siteRotulo || "Abrir a página do provedor"}
            </Button>
          )}
        </Box>
      )}

      {resultadoDoTeste && (
        <Box mt={2}>
          {/*
            Credencial boa COM aviso não pode aparecer em verde: no Resend a
            chave pode estar perfeita e o domínio não verificado, e aí o envio
            é recusado depois — longe de quem viu o "ok" aqui.
          */}
          <div
            className={
              !resultadoDoTeste.ok
                ? classes.erro
                : resultadoDoTeste.aviso
                ? classes.aviso
                : classes.ok
            }
          >
            {!resultadoDoTeste.ok
              ? resultadoDoTeste.erro
              : resultadoDoTeste.aviso ||
                "Credencial conferida. Nenhum e-mail foi enviado."}
          </div>
        </Box>
      )}

      <div className={classes.acoes}>
        <ButtonWithSpinner
          variant="contained"
          color="primary"
          loading={salvando}
          onClick={salvar}
        >
          Salvar
        </ButtonWithSpinner>

        {/* Testar não manda e-mail para ninguém: é handshake + autenticação. */}
        <ButtonWithSpinner
          variant="outlined"
          color="primary"
          loading={testando}
          onClick={testar}
        >
          Testar conexão
        </ButtonWithSpinner>

        {temSenha && (
          <Button color="secondary" onClick={remover}>
            Desconectar
          </Button>
        )}
      </div>

      <Divider className={classes.divisor} />

      <Typography className={classes.legenda}>
        Todo e-mail sai com link de descadastro, e quem clicar nele para de
        receber desta loja. Isso não é enfeite: sem esse link, o único botão que
        o destinatário tem é o de spam — e essa marcação derruba a entrega de
        todos os seus e-mails, inclusive os que não são cobrança.
      </Typography>
    </Box>
  );
};

export default EmailIntegrationCard;
