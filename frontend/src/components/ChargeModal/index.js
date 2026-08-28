import React, { useCallback, useEffect, useMemo, useState } from "react";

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
import InputLabel from "@material-ui/core/InputLabel";
import MenuItem from "@material-ui/core/MenuItem";
import Select from "@material-ui/core/Select";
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

const useStyles = makeStyles((theme) => ({
  aviso: {
    borderRadius: 6,
    padding: theme.spacing(1, 1.5),
    marginBottom: theme.spacing(1),
    fontSize: 13,
    lineHeight: 1.5,
  },
  atencao: {
    background: "rgba(237, 108, 2, 0.12)",
    border: "1px solid rgba(237, 108, 2, 0.4)",
    /*
     * A tinta é fixa porque o fundo é fixo: bloco pastel com texto do tema fica
     * quase branco sobre pastel no modo escuro. Armadilha já documentada no
     * CompaniesManager e no Prompts.
     */
    color: "#7A3E00",
  },
  erro: {
    background: "rgba(211, 47, 47, 0.12)",
    border: "1px solid rgba(211, 47, 47, 0.4)",
    color: "#7A1414",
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

const MOTIVO_FALHA = {
  sem_contato: "o lançamento não tem cliente vinculado",
  sem_numero: "o contato não tem número válido",
  sem_conexao: "não há conexão de WhatsApp disponível",
  janela_fechada:
    "a janela de 24h está fechada — escolha um template aprovado para poder enviar",
  descadastrado: "o número está descadastrado do SMS",
  sem_saldo: "a conta de SMS está sem saldo",
  recusado: "recusado",
  erro: "erro inesperado",
};

/**
 * Cobra uma conta a receber pelo WhatsApp e/ou por SMS.
 *
 * A prévia vem do SERVIDOR e é ela que decide o que a tela oferece: se a
 * janela de 24h está aberta, se o SMS está disponível e quanto ele custa em
 * segmentos. Calcular qualquer uma dessas coisas aqui seria uma segunda régua
 * — e a de SMS erraria caro, porque um único acento derruba o segmento de 160
 * para 70 caracteres e a conta chega dobrada sem nada na tela avisando.
 */
const ChargeModal = ({ open, onClose, entry, onCharged }) => {
  const classes = useStyles();

  const [previa, setPrevia] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const [texto, setTexto] = useState("");
  const [porWhatsapp, setPorWhatsapp] = useState(true);
  const [porSms, setPorSms] = useState(false);
  const [whatsappId, setWhatsappId] = useState("");

  const [templates, setTemplates] = useState([]);
  const [templateNome, setTemplateNome] = useState("");
  const [variaveis, setVariaveis] = useState({});

  const entryId = entry?.id;

  const carregarPrevia = useCallback(
    async (mensagem, conexao) => {
      if (!entryId) return;
      try {
        const { data } = await api.get(`/finance/${entryId}/charge`, {
          params: {
            ...(mensagem ? { mensagem } : {}),
            ...(conexao ? { whatsappId: conexao } : {}),
          },
        });
        setPrevia(data);
        return data;
      } catch (err) {
        toastError(err);
        return null;
      }
    },
    [entryId]
  );

  // Abertura: busca a prévia e semeia o texto com o modelo da empresa.
  useEffect(() => {
    if (!open || !entryId) return;

    setEnviando(false);
    setTemplateNome("");
    setVariaveis({});
    setTemplates([]);
    setCarregando(true);

    (async () => {
      const data = await carregarPrevia();
      if (data) {
        setTexto(data.mensagem || "");
        setPorWhatsapp(data.whatsapp?.disponivel !== false);
        setPorSms(Boolean(data.sms?.disponivel));
        setWhatsappId(data.whatsapp?.conexaoId || "");
      }
      setCarregando(false);
    })();
  }, [open, entryId, carregarPrevia]);

  /*
   * O texto muda: repergunta ao servidor.
   *
   * É o servidor quem conta os segmentos do SMS — o mesmo código que cobra. Um
   * contador próprio aqui divergiria, e a divergência apareceria como "a tela
   * disse 1 SMS e vieram 2 na fatura". Meio segundo de espera, para não pedir
   * a cada tecla.
   */
  useEffect(() => {
    if (!open || !entryId || carregando) return undefined;

    const t = setTimeout(() => carregarPrevia(texto, whatsappId), 500);
    return () => clearTimeout(t);
  }, [texto, whatsappId, open, entryId, carregando, carregarPrevia]);

  /*
   * Os dois valores saem para variáveis ANTES do array de dependências:
   * `previa?.whatsapp?.conexaoId` ali não é checável estaticamente e o lint
   * avisa — a mesma armadilha já anotada no KanbanChatDrawer, na Agenda e no
   * TicketsManagerTabs, onde ela virou laço infinito de requisições.
   */
  const conexaoDaPrevia = previa?.whatsapp?.conexaoId || null;
  const janelaExigeTemplate = Boolean(previa?.whatsapp?.precisaTemplate);

  // Janela fechada: só sai template, então a lista aprovada é carregada.
  useEffect(() => {
    if (!open || !porWhatsapp || !janelaExigeTemplate || !conexaoDaPrevia) {
      return;
    }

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

  const podeEnviar =
    !enviando &&
    !carregando &&
    (porWhatsapp || porSms) &&
    Boolean(texto.trim()) &&
    (!precisaTemplate || (Boolean(template) && !faltamVariaveis));

  const enviar = async () => {
    setEnviando(true);
    try {
      const { data } = await api.post(`/finance/${entryId}/charge`, {
        canais: { whatsapp: porWhatsapp, sms: porSms },
        mensagem: texto,
        whatsappId: whatsappId || undefined,
        template:
          precisaTemplate && template
            ? {
                name: template.name,
                languageCode: template.language,
                /*
                 * `processedText` + `manualVariables`, nunca um previewBody
                 * pronto: quem troca os {{n}} e monta os parâmetros da Meta é
                 * o backend, num lugar só. A Meta casa parâmetro por POSIÇÃO,
                 * e uma segunda montagem aqui divergiria justamente na ordem —
                 * o cliente receberia o valor certo no lugar errado, sem erro
                 * nenhum.
                 */
                processedText: corpoDoTemplate(template),
                manualVariables: variaveisParaEnvio(template, variaveis),
              }
            : undefined,
      });

      /*
       * O resultado é POR CANAL, e a tela conta os dois. Um "cobrança enviada"
       * genérico depois de o WhatsApp ter sido recusado faria o lojista
       * acreditar que o cliente recebeu.
       */
      const ok = [];
      const falhou = [];

      if (data.whatsapp) {
        if (data.whatsapp.ok) ok.push("WhatsApp");
        else
          falhou.push(
            `WhatsApp: ${
              data.whatsapp.detalhe ||
              MOTIVO_FALHA[data.whatsapp.motivo] ||
              "falhou"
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

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Cobrar {previa?.contato?.name || "cliente"}</DialogTitle>

      <DialogContent dividers>
        {carregando && (
          <Box display="flex" justifyContent="center" p={3}>
            <CircularProgress size={24} />
          </Box>
        )}

        {!carregando && previa && (
          <>
            <Typography variant="body2" color="textSecondary" gutterBottom>
              {previa.entry.description} — vence em{" "}
              {previa.entry.dueDate
                ? previa.entry.dueDate.split("-").reverse().join("/")
                : "a combinar"}
              {previa.entry.chargeCount > 0 &&
                ` · já cobrado ${previa.entry.chargeCount}x`}
            </Typography>

            {previa.contato?.number && (
              <Typography variant="caption" color="textSecondary">
                {previa.contato.number}
              </Typography>
            )}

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
                <div className={`${classes.aviso} ${classes.atencao}`} style={{ marginTop: 12 }}>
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
