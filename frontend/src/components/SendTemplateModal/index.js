import React, { useState, useEffect } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import Select from "@material-ui/core/Select";
import MenuItem from "@material-ui/core/MenuItem";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { comDdiDoBrasil } from "../../helpers/numeroBrasileiro";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import { limparCacheDeTemplates } from "../TemplatePicker";
import TemplateVariables from "../TemplateVariables";
import {
  corpoDoTemplate,
  variaveisParaEnvio,
  variaveisEmBranco,
} from "../../helpers/variaveisDoTemplate";
import CarrosselDoEnvio from "../CarrosselDoEnvio";
import {
  ehCarrossel,
  cardsDoEnvioVazios,
  variaveisDosCardsEmBranco,
  cardsParaEnvio,
} from "../../helpers/carrosselDeTemplate";

const useStyles = makeStyles((theme) => ({
  field: {
    marginBottom: theme.spacing(2),
  },
}));

const getComponentText = (template, type) =>
  template?.components?.find((c) => c.type === type)?.text || "";

/*
 * Carimba o DDI 55 além de tirar a pontuação — o mesmo `comDdiDoBrasil` do
 * ContactModal e da roleta, nunca uma segunda régua.
 *
 * Quem COLA um número por cima apaga o prefixo sem perceber, e colar é o caso
 * comum aqui: o número vem da O.S., de outra tela, de um bilhete. Até
 * 2026-08-31 o campo mandava o que estivesse escrito, e um número local sem
 * DDD criava um contato-fantasma no CRM — com a Meta ENTREGANDO o template
 * assim mesmo e a resposta do cliente caindo em outro atendimento.
 *
 * Isto conserta o campo à vista. Quem MANDA continua sendo o servidor
 * (`helpers/numeroDeDestinoDoTemplate`): régua que mora só no navegador não é
 * régua — basta a aba estar com bundle antigo.
 */
const somenteDigitos = (valor) => comDdiDoBrasil(valor);

/**
 * Envia um message template escolhendo a conexão e o destinatário — contato já
 * cadastrado ou número novo digitado na hora. O backend
 * (POST /official-templates/send-to) cria contato e atendimento quando não
 * existem, e é o único caminho que inicia conversa com a janela de 24h
 * fechada.
 *
 * `onSent` recebe { ticketId, uuid } para quem chama poder abrir a conversa.
 */
const SendTemplateModal = ({ open, onClose, initialNumber, onSent }) => {
  const classes = useStyles();

  const [connections, setConnections] = useState([]);
  const [whatsappId, setWhatsappId] = useState("");
  const [number, setNumber] = useState("");
  const [templates, setTemplates] = useState([]);
  const [templateName, setTemplateName] = useState("");
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [sending, setSending] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [variaveis, setVariaveis] = useState({});
  // Carrossel: a mídia e as variáveis de cada card (ver CarrosselDoEnvio).
  const [cardsDoEnvio, setCardsDoEnvio] = useState([]);

  // destinatário
  const [contatos, setContatos] = useState([]);
  const [buscaDeContato, setBuscaDeContato] = useState("");
  const [textoDoDestino, setTextoDoDestino] = useState("");
  const [contatoEscolhido, setContatoEscolhido] = useState(null);
  const [buscandoContatos, setBuscandoContatos] = useState(false);

  // carrega as conexões com suporte a template ao abrir
  useEffect(() => {
    if (!open) return;
    setNumber(somenteDigitos(initialNumber));
    setTextoDoDestino(initialNumber || "");
    setContatoEscolhido(null);
    setContatos([]);
    setBuscaDeContato("");
    setWhatsappId("");
    setTemplates([]);
    setTemplateName("");
    setVariaveis({});

    const fetchConnections = async () => {
      try {
        const { data } = await api.get("/official-connections");
        setConnections(data || []);
        if ((data || []).length === 1) setWhatsappId(data[0].id);
      } catch (err) {
        toastError(err);
      }
    };
    fetchConnections();
  }, [open, initialNumber]);

  // Busca de contatos já cadastrados — mesma régua do NewTicketModal (3 letras
  // e meio segundo), para não disparar uma requisição por tecla digitada.
  useEffect(() => {
    if (!open || buscaDeContato.length < 3) {
      setContatos([]);
      setBuscandoContatos(false);
      return;
    }
    setBuscandoContatos(true);
    const timer = setTimeout(() => {
      const buscar = async () => {
        try {
          const { data } = await api.get("contacts", {
            params: { searchParam: buscaDeContato },
          });
          setContatos(data.contacts || []);
        } catch (err) {
          toastError(err);
        } finally {
          setBuscandoContatos(false);
        }
      };
      buscar();
    }, 500);
    return () => clearTimeout(timer);
  }, [buscaDeContato, open]);

  // carrega templates quando escolhe a conexão
  useEffect(() => {
    if (!whatsappId) {
      setTemplates([]);
      return;
    }
    const fetchTemplates = async () => {
      setLoadingTemplates(true);
      setTemplateName("");
      setVariaveis({});
      try {
        const { data } = await api.get(`/official-templates/${whatsappId}`);
        setTemplates(data || []);
      } catch (err) {
        toastError(err);
      } finally {
        setLoadingTemplates(false);
      }
    };
    fetchTemplates();
  }, [whatsappId]);

  const selectedTemplate = templates.find((t) => t.name === templateName);

  const handleSync = async () => {
    if (!whatsappId) return;
    setSyncing(true);
    setTemplateName("");
    setVariaveis({});
    try {
      const { data } = await api.post(`/official-templates/${whatsappId}/sync`);
      setTemplates(data || []);
      toast.success("Templates sincronizados!");
      limparCacheDeTemplates();
    } catch (err) {
      toastError(err);
    } finally {
      setSyncing(false);
    }
  };

  const carrossel = ehCarrossel(selectedTemplate);
  const emBranco = [
    ...variaveisEmBranco(selectedTemplate, variaveis),
    ...(carrossel ? variaveisDosCardsEmBranco(selectedTemplate, cardsDoEnvio) : []),
  ];

  const handleSend = async () => {
    if (!whatsappId || !number || !selectedTemplate) {
      toast.warn("Selecione a conexão, o destinatário e o template.");
      return;
    }
    if (emBranco.length) {
      toast.warn("Preencha todas as variáveis do modelo.");
      return;
    }
    setSending(true);
    try {
      const { data } = await api.post("/official-templates/send-to", {
        whatsappId,
        number,
        templateName: selectedTemplate.name,
        languageCode: selectedTemplate.language,
        // `processedText` + `manualVariables` no lugar do `previewBody`
        // pronto: quem troca os {{n}} e monta os parâmetros da Meta é o
        // backend, num lugar só. Modelo sem variável passa igual — o texto
        // volta intacto.
        processedText: corpoDoTemplate(selectedTemplate),
        manualVariables: variaveisParaEnvio(selectedTemplate, variaveis),
        // Carrossel: quem acha a mídia de cada card e monta os componentes é
        // o backend (PrepararCarrosselService), contra o template APROVADO.
        ...(carrossel
          ? { carrossel: { cards: cardsParaEnvio(selectedTemplate, cardsDoEnvio) } }
          : {}),
      });
      toast.success("Template enviado!");
      if (onSent) onSent(data);
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSending(false);
    }
  };

  const rotuloDoContato = (opcao) => {
    if (typeof opcao === "string") return opcao;
    return `${opcao.name} - ${opcao.number}`;
  };

  /*
   * Menos de 12 dígitos é o número sem DDD. A mesma régua do servidor, aqui só
   * para dizer o motivo ANTES do clique — o `comDdiDoBrasil` acima já carimba
   * o 55 em 10 e 11 dígitos, então o que sobra abaixo de 12 é DDD faltando.
   */
  const numeroIncompleto = number.length > 0 && number.length < 12;

  const textoDeApoio = () => {
    if (numeroIncompleto) {
      return "Falta o DDD: informe o número completo (ex.: 92 99401-3297).";
    }
    if (contatoEscolhido) {
      return `Contato cadastrado: ${contatoEscolhido.name} (${number})`;
    }
    if (number) {
      return `Número novo: ${number}. O contato é criado no envio.`;
    }
    return "Digite 3 letras para procurar um contato, ou o número completo.";
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Enviar template</DialogTitle>
      <DialogContent dividers>
        <FormControl variant="outlined" fullWidth className={classes.field}>
          <InputLabel>De (conexão)</InputLabel>
          <Select
            value={whatsappId}
            onChange={(e) => setWhatsappId(e.target.value)}
            label="De (conexão)"
          >
            {connections.length === 0 && (
              <MenuItem value="" disabled>
                Nenhuma conexão com suporte a templates
              </MenuItem>
            )}
            {connections.map((conn) => (
              <MenuItem key={conn.id} value={conn.id}>
                {conn.name}
                {conn.displayPhoneNumber ? ` — ${conn.displayPhoneNumber}` : ""}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        {/*
         * freeSolo: o mesmo campo atende contato já cadastrado (escolhido na
         * lista) e número novo (digitado). Dois campos separados obrigariam
         * quem envia a decidir, antes de procurar, se o contato já existe.
         */}
        <Autocomplete
          freeSolo
          fullWidth
          className={classes.field}
          options={contatos}
          loading={buscandoContatos}
          filterOptions={(x) => x}
          getOptionLabel={rotuloDoContato}
          renderOption={(opcao) => (
            <Typography component="span" style={{ fontSize: 14 }}>
              {opcao.name} — {opcao.number}
            </Typography>
          )}
          inputValue={textoDoDestino}
          onInputChange={(e, valor, motivo) => {
            setTextoDoDestino(valor);
            // "reset" é o preenchimento do rótulo depois de escolher na lista.
            // Ali o número já veio do onChange, e reler o rótulo
            // ("Nome - 5511...") como se fosse digitação apagaria a escolha.
            if (motivo === "input") {
              setContatoEscolhido(null);
              setBuscaDeContato(valor);
              setNumber(somenteDigitos(valor));
            }
          }}
          onChange={(e, valor) => {
            if (valor && typeof valor === "object") {
              setContatoEscolhido(valor);
              setNumber(somenteDigitos(valor.number));
            } else {
              setContatoEscolhido(null);
              setNumber(somenteDigitos(valor));
            }
          }}
          renderInput={(params) => (
            <TextField
              {...params}
              label="Para (contato ou número com DDI, ex: 5511999998888)"
              variant="outlined"
              helperText={textoDeApoio()}
              InputProps={{
                ...params.InputProps,
                endAdornment: (
                  <React.Fragment>
                    {buscandoContatos ? (
                      <CircularProgress color="inherit" size={20} />
                    ) : null}
                    {params.InputProps.endAdornment}
                  </React.Fragment>
                ),
              }}
            />
          )}
        />

        <FormControl variant="outlined" fullWidth className={classes.field}>
          <InputLabel>Template</InputLabel>
          <Select
            value={templateName}
            onChange={(e) => {
              setTemplateName(e.target.value);
              setCardsDoEnvio(
                cardsDoEnvioVazios(templates.find((t) => t.name === e.target.value))
              );
              // Modelo novo, variáveis novas: manter o que estava preenchido
              // encheria os campos do modelo seguinte com o valor do anterior,
              // e o {{2}} de um raramente quer dizer o mesmo do outro.
              setVariaveis({});
            }}
            label="Template"
            disabled={!whatsappId || loadingTemplates}
          >
            {loadingTemplates && (
              <MenuItem value="" disabled>
                Carregando...
              </MenuItem>
            )}
            {!loadingTemplates && templates.length === 0 && (
              <MenuItem value="" disabled>
                Nenhum template aprovado
              </MenuItem>
            )}
            {templates.map((t) => (
              <MenuItem key={`${t.name}_${t.language}`} value={t.name}>
                {t.name} ({t.language}){ehCarrossel(t) ? " · carrossel" : ""}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        {selectedTemplate && (
          <>
            {getComponentText(selectedTemplate, "HEADER") && (
              <Typography variant="caption">
                <b>{getComponentText(selectedTemplate, "HEADER")}</b>
              </Typography>
            )}
            <TemplateVariables
              template={selectedTemplate}
              valores={variaveis}
              onChange={setVariaveis}
            />
            {carrossel && (
              <CarrosselDoEnvio
                template={selectedTemplate}
                valores={cardsDoEnvio}
                onChange={setCardsDoEnvio}
              />
            )}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button
          onClick={handleSync}
          color="primary"
          disabled={!whatsappId || loadingTemplates || syncing}
          style={{ marginRight: "auto" }}
        >
          {syncing ? (
            <CircularProgress size={18} color="inherit" />
          ) : (
            "Sincronizar"
          )}
        </Button>
        <Button onClick={onClose} color="secondary" disabled={sending}>
          Cancelar
        </Button>
        <Button
          onClick={handleSend}
          color="primary"
          variant="contained"
          disabled={
            sending ||
            !whatsappId ||
            !number ||
            numeroIncompleto ||
            !templateName ||
            !!emBranco.length
          }
        >
          {sending ? <CircularProgress size={20} color="inherit" /> : "Enviar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default SendTemplateModal;
