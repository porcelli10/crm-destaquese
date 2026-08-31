import React, { useCallback, useEffect, useMemo, useState } from "react";

import Autocomplete from "@material-ui/lab/Autocomplete";
import Box from "@material-ui/core/Box";
import Button from "@material-ui/core/Button";
import Checkbox from "@material-ui/core/Checkbox";
import Chip from "@material-ui/core/Chip";
import CircularProgress from "@material-ui/core/CircularProgress";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import Divider from "@material-ui/core/Divider";
import FormControl from "@material-ui/core/FormControl";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Grid from "@material-ui/core/Grid";
import InputAdornment from "@material-ui/core/InputAdornment";
import InputLabel from "@material-ui/core/InputLabel";
import MenuItem from "@material-ui/core/MenuItem";
import Select from "@material-ui/core/Select";
import Switch from "@material-ui/core/Switch";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import TemplateVariables from "../TemplateVariables";
import {
  corpoDoTemplate,
  variaveisEmBranco,
  variaveisParaEnvio,
} from "../../helpers/variaveisDoTemplate";
import { hojeISO } from "../../helpers/finance";

const useStyles = makeStyles((theme) => ({
  aviso: {
    borderRadius: 6,
    padding: theme.spacing(1, 1.5),
    marginTop: theme.spacing(1.5),
    fontSize: 13,
    lineHeight: 1.5,
    background: "rgba(237, 108, 2, 0.12)",
    border: "1px solid rgba(237, 108, 2, 0.4)",
    /*
     * A tinta é fixa porque o fundo é fixo: bloco pastel com texto do tema fica
     * quase branco sobre pastel no modo escuro. Armadilha já documentada no
     * CompaniesManager e no Prompts.
     */
    color: "#7A3E00",
  },
  variaveis: { display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 },
  contagem: {
    display: "flex",
    justifyContent: "space-between",
    marginTop: 4,
    color: theme.palette.tintaSuave,
    fontSize: 12,
  },
}));

const MOTIVO_SMS = {
  sem_integracao:
    "Esta empresa ainda não conectou uma conta de SMS. Configure em Administração › SMS.",
  sem_numero: "Este contato não tem número de telefone.",
  descadastrado: "Este número pediu para não receber mais SMS.",
};

const MOTIVO_WHATSAPP = {
  sem_conexao: "Nenhuma conexão com suporte a cobrança nesta empresa.",
  muitas_conexoes: "Escolha por qual número cobrar.",
};

/*
 * As quatro recusas do e-mail pedem ações diferentes, e por isso são frases
 * diferentes. A do meio vai ser a mais comum por muito tempo: medido em
 * 2026-08-31, 9 dos 95.987 contatos têm endereço cadastrado.
 */
const MOTIVO_EMAIL = {
  sem_integracao:
    "Esta empresa ainda não conectou uma conta de e-mail. Configure em Configurações › E-mail.",
  desligada: "O envio de e-mail está desligado nas configurações.",
  incompleta: "A conta de e-mail está incompleta (falta servidor ou remetente).",
  sem_email: "Este contato não tem e-mail cadastrado.",
  descadastrado: "Este e-mail pediu para não receber mais mensagens.",
};

const MOTIVO_FALHA = {
  sem_contato: "o lançamento não tem cliente vinculado",
  sem_numero: "o contato não tem número válido",
  sem_email: "o contato não tem e-mail cadastrado",
  sem_integracao: "esta empresa não tem conta de e-mail conectada",
  sem_conexao: "não há conexão de WhatsApp disponível",
  janela_fechada:
    "a janela de 24h está fechada — escolha um template aprovado para poder enviar",
  descadastrado: "o número está descadastrado do SMS",
  sem_saldo: "a conta de SMS está sem saldo",
  recusado: "recusado",
  erro: "erro inesperado",
};

/**
 * Cobra um cliente pelo WhatsApp e/ou por SMS.
 *
 * **Um componente, dois modos**, e não dois componentes:
 *
 * | | |
 * |---|---|
 * | `entry` | cobra uma conta a receber que já existe (linha do Caixa) |
 * | sem `entry` | cobrança avulsa — do menu da conversa ou do cabeçalho do Caixa |
 *
 * A parte que decide o envio é a mesma nos dois: canais, janela de 24h,
 * template, contagem de SMS. Duas telas divergiriam justamente aí — uma
 * respeitaria a janela e a outra não, conforme de onde a pessoa clicou.
 *
 * A prévia vem do SERVIDOR e é **dirigida pelo contato**: janela e descadastro
 * são dele, não do lançamento. Por isso trocar o cliente refaz a prévia.
 */
const ChargeModal = ({ open, onClose, entry, contact, onCharged }) => {
  const classes = useStyles();

  const avulso = !entry?.id;

  const [previa, setPrevia] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const [contato, setContato] = useState(null);
  const [buscaContato, setBuscaContato] = useState("");
  const [contatos, setContatos] = useState([]);
  const [buscandoContato, setBuscandoContato] = useState(false);

  const [texto, setTexto] = useState("");
  const [porWhatsapp, setPorWhatsapp] = useState(true);
  const [porSms, setPorSms] = useState(false);
  const [porEmail, setPorEmail] = useState(false);
  const [whatsappId, setWhatsappId] = useState("");

  // Só no modo avulso; no modo lançamento estes vêm da linha.
  const [valor, setValor] = useState("");
  const [vencimento, setVencimento] = useState(hojeISO());
  const [descricao, setDescricao] = useState("");
  const [lancarNoCaixa, setLancarNoCaixa] = useState(true);

  const [templates, setTemplates] = useState([]);
  const [templateNome, setTemplateNome] = useState("");
  const [variaveis, setVariaveis] = useState({});

  const contatoId = contato?.id || null;

  /*
   * O que descreve a dívida. No modo lançamento sai da linha do Caixa, que a
   * tela já tem — não custa requisição; no avulso, do formulário.
   */
  const dados = avulso
    ? { valor, vencimento, descricao }
    : {
        valor: entry?.amount,
        vencimento: entry?.dueDate,
        descricao: entry?.description,
      };

  const carregarPrevia = useCallback(
    async (params) => {
      if (!params.contactId) {
        setPrevia(null);
        return null;
      }
      try {
        const { data } = await api.get("/finance/charge-preview", { params });
        setPrevia(data);
        return data;
      } catch (err) {
        toastError(err);
        return null;
      }
    },
    []
  );

  // Abertura: zera tudo e semeia com o que já se sabe.
  useEffect(() => {
    if (!open) return;

    setEnviando(false);
    setTemplateNome("");
    setVariaveis({});
    setTemplates([]);
    setPrevia(null);
    setTexto("");
    setWhatsappId("");
    setBuscaContato("");
    setContatos([]);

    const inicial = entry?.contact || contact || null;
    setContato(inicial);

    if (avulso) {
      setValor("");
      setVencimento(hojeISO());
      setDescricao("");
      setLancarNoCaixa(true);
    }

    if (!inicial) return;

    setCarregando(true);
    (async () => {
      const data = await carregarPrevia({
        contactId: inicial.id,
        ...(avulso ? {} : { valor: entry?.amount, vencimento: entry?.dueDate, descricao: entry?.description }),
      });
      if (data) {
        setTexto(data.mensagem || "");
        setPorWhatsapp(data.whatsapp?.disponivel !== false);
        setPorSms(Boolean(data.sms?.disponivel));
        // O e-mail vem marcado quando dá para usar: ele é o canal que não
        // custa nada, então não há por que a pessoa ter de lembrar de ligá-lo.
        setPorEmail(Boolean(data.email?.disponivel));
        setWhatsappId(data.whatsapp?.conexaoId || "");
      }
      setCarregando(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entry?.id, contact?.id]);

  /*
   * Busca de contatos: três letras e meio segundo, a mesma régua do
   * NewTicketModal. Menos que isso devolve a base inteira a cada tecla.
   */
  useEffect(() => {
    if (!open || buscaContato.length < 3) return undefined;

    setBuscandoContato(true);
    const t = setTimeout(async () => {
      try {
        const { data } = await api.get("contacts", {
          params: { searchParam: buscaContato },
        });
        setContatos(data.contacts || []);
      } catch (err) {
        toastError(err);
      } finally {
        setBuscandoContato(false);
      }
    }, 500);

    return () => clearTimeout(t);
  }, [buscaContato, open]);

  /*
   * Repergunta ao servidor quando o texto, o contato ou a conexão mudam.
   *
   * É o servidor quem conta os segmentos do SMS — o mesmo código que cobra. Um
   * contador próprio aqui divergiria, e a divergência apareceria como "a tela
   * disse 1 SMS e vieram 2 na fatura". E a janela de 24h é do CONTATO: trocar
   * o cliente muda se dá para mandar texto livre.
   */
  useEffect(() => {
    if (!open || carregando || !contatoId) return undefined;

    const t = setTimeout(() => {
      carregarPrevia({
        contactId: contatoId,
        mensagem: texto || undefined,
        whatsappId: whatsappId || undefined,
        valor: dados.valor ?? undefined,
        vencimento: dados.vencimento || undefined,
        descricao: dados.descricao || undefined,
      });
    }, 500);

    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto, whatsappId, contatoId, open, carregando, dados.valor, dados.vencimento, dados.descricao]);

  const conexaoDaPrevia = previa?.whatsapp?.conexaoId || null;
  const janelaExigeTemplate = Boolean(previa?.whatsapp?.precisaTemplate);

  // Janela fechada: só sai template, então a lista aprovada é carregada.
  useEffect(() => {
    if (!open || !porWhatsapp || !janelaExigeTemplate || !conexaoDaPrevia) return;

    (async () => {
      try {
        const { data } = await api.get(`/official-templates/${conexaoDaPrevia}`);
        setTemplates(data || []);
      } catch (err) {
        toastError(err);
      }
    })();
  }, [open, porWhatsapp, janelaExigeTemplate, conexaoDaPrevia]);

  const template = useMemo(
    () => templates.find((t) => t.name === templateNome) || null,
    [templates, templateNome]
  );

  const precisaTemplate = porWhatsapp && janelaExigeTemplate;

  const faltamVariaveis = template
    ? variaveisEmBranco(template, variaveis).length > 0
    : false;

  /*
   * Lançar no Caixa exige valor: uma conta a receber de R$ 0 não diz nada a
   * ninguém e ainda entra no total como se fosse dívida. Só mandar a mensagem
   * não exige — "você tem um valor em aberto" é cobrança legítima quando o
   * número já foi combinado na conversa.
   */
  const faltaValor = avulso && lancarNoCaixa && !Number(String(valor).replace(",", "."));

  const podeEnviar =
    !enviando &&
    !carregando &&
    Boolean(contato) &&
    (porWhatsapp || porSms || porEmail) &&
    Boolean(texto.trim()) &&
    !faltaValor &&
    (!precisaTemplate || (Boolean(template) && !faltamVariaveis));

  const enviar = async () => {
    setEnviando(true);

    const comum = {
      canais: { whatsapp: porWhatsapp, sms: porSms, email: porEmail },
      mensagem: texto,
      whatsappId: whatsappId || undefined,
      template:
        precisaTemplate && template
          ? {
              name: template.name,
              languageCode: template.language,
              /*
               * `processedText` + `manualVariables`, nunca um previewBody
               * pronto: quem troca os {{n}} e monta os parâmetros da Meta é o
               * backend, num lugar só. A Meta casa parâmetro por POSIÇÃO, e uma
               * segunda montagem aqui divergiria justamente na ordem — o
               * cliente receberia o valor certo no lugar errado.
               */
              processedText: corpoDoTemplate(template),
              manualVariables: variaveisParaEnvio(template, variaveis),
            }
          : undefined,
    };

    try {
      const { data } = avulso
        ? await api.post("/finance/charge", {
            ...comum,
            contactId: contato.id,
            lancarNoCaixa,
            valor,
            vencimento,
            descricao,
          })
        : await api.post(`/finance/${entry.id}/charge`, {
            ...comum,
            /*
             * Grava o cliente no lançamento, não usa de passagem: sem isso a
             * pessoa reescolheria o mesmo contato a cada cobrança. Medido em
             * 28/08, ZERO dos 127 lançamentos tinham contato — então este é o
             * caminho normal, não a exceção.
             */
            contactId: contato.id,
          });

      const ok = [];
      const falhou = [];

      if (data.whatsapp) {
        if (data.whatsapp.ok) ok.push("WhatsApp");
        else
          falhou.push(
            `WhatsApp: ${
              data.whatsapp.detalhe || MOTIVO_FALHA[data.whatsapp.motivo] || "falhou"
            }`
          );
      }

      if (data.sms) {
        if (data.sms.ok) ok.push("SMS");
        else
          falhou.push(
            `SMS: ${data.sms.detalhe || MOTIVO_FALHA[data.sms.motivo] || "falhou"}`
          );
      }

      if (data.email) {
        if (data.email.ok) ok.push("e-mail");
        else
          falhou.push(
            `E-mail: ${
              data.email.detalhe || MOTIVO_FALHA[data.email.motivo] || "falhou"
            }`
          );
      }

      /*
       * O resultado é POR CANAL, e a tela conta os dois. Um "cobrança enviada"
       * genérico depois de o WhatsApp ter sido recusado faria o lojista
       * acreditar que o cliente recebeu.
       */
      if (ok.length) toast.success(`Cobrança enviada por ${ok.join(" e ")}.`);
      falhou.forEach((f) => toast.error(f));

      if (onCharged) await onCharged(data);

      // Só fecha quando alguma coisa saiu: com tudo recusado, fechar esconderia
      // o motivo e a pessoa tentaria de novo sem mudar nada.
      if (ok.length) onClose();
      else setEnviando(false);
    } catch (err) {
      toastError(err);
      setEnviando(false);
    }
  };

  const sms = previa?.sms;
  const whats = previa?.whatsapp;
  const email = previa?.email;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        {contato?.name ? `Cobrar ${contato.name}` : "Cobrar cliente"}
      </DialogTitle>

      <DialogContent dividers>
        {/*
          * O seletor de cliente aparece SEMPRE, inclusive no modo lançamento:
          * é ele que destrava a conta a receber que nasceu sem contato — e são
          * todas — sem obrigar a fechar, abrir o Editar, salvar e voltar.
          */}
        <Autocomplete
          options={contatos}
          value={contato}
          loading={buscandoContato}
          getOptionLabel={(o) => {
            if (!o) return "";
            if (o.name && o.number) return `${o.name} — ${o.number}`;
            return o.name || o.number || "";
          }}
          getOptionSelected={(o, v) => o?.id === v?.id}
          onChange={(_, valorNovo) => setContato(valorNovo)}
          onInputChange={(_, t) => setBuscaContato(t)}
          noOptionsText={
            buscaContato.length < 3
              ? "Digite ao menos 3 letras"
              : "Nenhum contato encontrado"
          }
          renderInput={(params) => (
            <TextField
              {...params}
              label="Cliente"
              variant="outlined"
              margin="dense"
              InputProps={{
                ...params.InputProps,
                endAdornment: (
                  <>
                    {buscandoContato ? <CircularProgress size={18} /> : null}
                    {params.InputProps.endAdornment}
                  </>
                ),
              }}
            />
          )}
        />

        {avulso && (
          <Grid container spacing={1}>
            <Grid item xs={12} sm={4}>
              <TextField
                label="Valor"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                variant="outlined"
                margin="dense"
                fullWidth
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">R$</InputAdornment>
                  ),
                }}
              />
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField
                label="Vencimento"
                type="date"
                value={vencimento}
                onChange={(e) => setVencimento(e.target.value)}
                variant="outlined"
                margin="dense"
                fullWidth
                InputLabelProps={{ shrink: true }}
              />
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField
                label="Referente a"
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                variant="outlined"
                margin="dense"
                fullWidth
              />
            </Grid>
            <Grid item xs={12}>
              <FormControlLabel
                control={
                  <Switch
                    checked={lancarNoCaixa}
                    color="primary"
                    onChange={(e) => setLancarNoCaixa(e.target.checked)}
                  />
                }
                label="Lançar no Caixa como conta a receber"
              />
              <Typography variant="caption" color="textSecondary" component="p">
                {lancarNoCaixa
                  ? "A dívida entra no total “A receber” e aparece como vencida no prazo."
                  : "Só a mensagem: nada é gravado no Caixa e não dá para saber depois quem foi cobrado."}
              </Typography>
            </Grid>
          </Grid>
        )}

        {!avulso && entry && (
          <Typography variant="body2" color="textSecondary">
            {entry.description}
            {entry.chargeCount > 0 && ` · já cobrado ${entry.chargeCount}x`}
          </Typography>
        )}

        {!contato && (
          <Typography
            variant="body2"
            color="textSecondary"
            style={{ marginTop: 12 }}
          >
            Escolha o cliente para ver por onde dá para cobrar.
          </Typography>
        )}

        {contato && carregando && (
          <Box display="flex" justifyContent="center" p={3}>
            <CircularProgress size={24} />
          </Box>
        )}

        {contato && !carregando && previa && (
          <>
            <Box mt={1.5} mb={1}>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={porWhatsapp}
                    color="primary"
                    disabled={!whats?.disponivel}
                    onChange={(e) => setPorWhatsapp(e.target.checked)}
                  />
                }
                label={
                  whats?.disponivel
                    ? `WhatsApp${whats.conexaoNome ? ` (${whats.conexaoNome})` : ""}`
                    : `WhatsApp — ${MOTIVO_WHATSAPP[whats?.motivo] || "indisponível"}`
                }
              />
              <FormControlLabel
                control={
                  <Checkbox
                    checked={porSms}
                    color="primary"
                    disabled={!sms?.disponivel}
                    onChange={(e) => setPorSms(e.target.checked)}
                  />
                }
                label={
                  sms?.disponivel
                    ? "SMS"
                    : `SMS — ${MOTIVO_SMS[sms?.motivo] || "indisponível"}`
                }
              />
              <FormControlLabel
                control={
                  <Checkbox
                    checked={porEmail}
                    color="primary"
                    disabled={!email?.disponivel}
                    onChange={(e) => setPorEmail(e.target.checked)}
                  />
                }
                label={
                  email?.disponivel
                    ? `E-mail${email.endereco ? ` (${email.endereco})` : ""}`
                    : `E-mail — ${MOTIVO_EMAIL[email?.motivo] || "indisponível"}`
                }
              />
            </Box>

            {/* Mais de uma conexão: a Ritech tem Varejo e Atacado, e cobrar
                pelo número errado manda o cliente responder para a loja
                errada. */}
            {whats?.conexoes?.length > 1 && porWhatsapp && (
              <FormControl variant="outlined" size="small" fullWidth margin="dense">
                <InputLabel>Cobrar por qual número</InputLabel>
                <Select
                  value={whatsappId}
                  label="Cobrar por qual número"
                  onChange={(e) => setWhatsappId(e.target.value)}
                >
                  {whats.conexoes.map((c) => (
                    <MenuItem key={c.id} value={c.id}>
                      {c.name}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}

            <TextField
              label="Mensagem"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              multiline
              minRows={4}
            />

            <div className={classes.variaveis}>
              {(previa.variaveis || []).map((v) => (
                <Chip
                  key={v.key}
                  size="small"
                  variant="outlined"
                  label={v.key}
                  title={v.label}
                  onClick={() => setTexto((t) => `${t}${v.key}`)}
                />
              ))}
            </div>

            {porSms && sms && (
              <div className={classes.contagem}>
                <span>
                  {sms.segmentos} SMS · {sms.caracteres} caracteres
                </span>
                {/* O acento é o que dobra a conta, e dizer QUAL permite
                    corrigir. Só o preço dobrado, sem explicação, não ajuda. */}
                {sms.alfabeto === "unicode" && (
                  <span>
                    dobra o custo por: {sms.forcaramUnicode.slice(0, 6).join(" ")}
                  </span>
                )}
              </div>
            )}

            {precisaTemplate && (
              <Box mt={2}>
                <Divider />
                <div className={classes.aviso}>
                  <b>A janela de 24h está fechada.</b> Este cliente não escreve
                  para a loja há mais de um dia, então a Meta só aceita
                  <b> template aprovado</b> — o texto acima não sairia pelo
                  WhatsApp. Ele continua valendo para o SMS.
                </div>

                <FormControl variant="outlined" size="small" fullWidth margin="dense">
                  <InputLabel>Template aprovado</InputLabel>
                  <Select
                    value={templateNome}
                    label="Template aprovado"
                    onChange={(e) => {
                      setTemplateNome(e.target.value);
                      setVariaveis({});
                    }}
                  >
                    {templates.length === 0 && (
                      <MenuItem value="" disabled>
                        Nenhum template aprovado nesta conexão
                      </MenuItem>
                    )}
                    {templates.map((t) => (
                      <MenuItem key={`${t.name}_${t.language}`} value={t.name}>
                        {t.name} ({t.language})
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>

                {template && (
                  <>
                    <Typography variant="caption" color="textSecondary">
                      {corpoDoTemplate(template)}
                    </Typography>
                    <TemplateVariables
                      template={template}
                      valores={variaveis}
                      onChange={setVariaveis}
                    />
                  </>
                )}
              </Box>
            )}

            {/* Sem gateway não há webhook: dizer o contrário prometeria uma
                conciliação que não existe. */}
            <Typography
              variant="caption"
              color="textSecondary"
              component="p"
              style={{ marginTop: 12 }}
            >
              A mensagem avisa da dívida; o pagamento acontece fora do CRM. A
              baixa no Caixa continua sendo manual.
            </Typography>
          </>
        )}
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose} color="secondary" disabled={enviando}>
          Cancelar
        </Button>
        <Button
          onClick={enviar}
          color="primary"
          variant="contained"
          disabled={!podeEnviar}
        >
          {enviando ? <CircularProgress size={18} color="inherit" /> : "Cobrar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ChargeModal;
