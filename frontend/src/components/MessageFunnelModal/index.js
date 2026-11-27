import React, { useEffect, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import FormControl from "@material-ui/core/FormControl";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Grid from "@material-ui/core/Grid";
import IconButton from "@material-ui/core/IconButton";
import InputLabel from "@material-ui/core/InputLabel";
import MenuItem from "@material-ui/core/MenuItem";
import Paper from "@material-ui/core/Paper";
import Select from "@material-ui/core/Select";
import Switch from "@material-ui/core/Switch";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import MediaAssetPicker from "../MediaAssetPicker";
import TemplateComVariaveis, {
  conferirVariaveisDoTemplate,
} from "../TemplateComVariaveis";

import CampoDeSms from "../AutomationBuilderModal/CampoDeSms";
// A coluna vem como texto JSON; a tela trabalha com o objeto.
const lerVariaveis = (bruto) => {
  if (!bruto) return null;
  if (typeof bruto === "object") return bruto;
  try {
    return JSON.parse(bruto);
  } catch {
    return null;
  }
};

const useStyles = makeStyles((theme) => ({
  passo: {
    padding: 12,
    marginBottom: 12,
    display: "flex",
    flexDirection: "column",
    gap: 12,
  },
  cabecalhoDoPasso: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
  },
  numero: { fontWeight: 700, color: theme.palette.tintaSuave },
  ajuda: { display: "block", marginTop: 4 },
}));

const CANAIS = [
  { key: "whatsapp", label: "WhatsApp" },
  { key: "sms", label: "SMS" },
  { key: "email", label: "E-mail" },
];

// "📞 Ligação (IA)": o agente de IA telefona para o contato (evento agent.call). Só aparece para empresa com
// a configuração `ligacaoIa` = "true" — o servidor (SalvarFunilService) é quem trava de verdade.
const CANAL_LIGACAO = { key: "ligacao", label: "📞 Ligação (IA)" };

/**
 * Unidade em que o tempo do passo é DIGITADO. O que vai ao servidor continua
 * sendo minutos (`delayMinutes`); a unidade é só da tela, e por isso sai do
 * corpo antes de salvar.
 */
const UNIDADES = [
  { key: "min", label: "minuto(s)", fator: 1 },
  { key: "h", label: "hora(s)", fator: 60 },
  { key: "d", label: "dia(s)", fator: 60 * 24 },
];

const fatorDa = (unidade) =>
  (UNIDADES.find((u) => u.key === unidade) || UNIDADES[0]).fator;

/** A maior unidade em que o valor gravado cabe inteiro: 2880 abre como 2 dias. */
const unidadeDe = (minutos) => {
  const m = Number(minutos) || 0;
  if (m > 0 && m % (60 * 24) === 0) return "d";
  if (m > 0 && m % 60 === 0) return "h";
  return "min";
};

const passoNovo = (posicao) => ({
  channel: "whatsapp",
  // Sugere um espaçamento em vez de empilhar tudo no minuto zero: dois passos
  // no mesmo instante chegam como duas mensagens coladas, que lê como robô.
  delayMinutes: posicao === 0 ? 0 : posicao * 60,
  unidade: posicao === 0 ? "min" : "h",
  body: "",
  subject: "",
  templateName: "",
  templateLanguage: "",
  templateVariables: null,
  mediaId: null,
  active: true,
});

/**
 * Monta um funil: nome, e a lista ordenada de passos.
 *
 * O tempo é digitado em minutos, horas ou dias, sempre contados do INÍCIO do
 * funil e não do passo anterior — é o que permite o servidor enfileirar tudo
 * de uma vez. Ao servidor vai sempre em minutos.
 */
const MessageFunnelModal = ({ open, onClose, funnel, onSaved }) => {
  const classes = useStyles();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [active, setActive] = useState(true);
  const [stopOnReply, setStopOnReply] = useState(true);
  const [passos, setPassos] = useState([passoNovo(0)]);
  const [salvando, setSalvando] = useState(false);
  const [ligacaoIa, setLigacaoIa] = useState(false);

  useEffect(() => {
    if (!open) return;
    api
      .get("/settings")
      .then(({ data }) => setLigacaoIa(String((data || []).find((s) => s.key === "ligacaoIa")?.value) === "true"))
      .catch(() => setLigacaoIa(false));
  }, [open]);

  useEffect(() => {
    if (!open) return;

    if (funnel) {
      setName(funnel.name || "");
      setDescription(funnel.description || "");
      setActive(funnel.active !== false);
      setStopOnReply(funnel.stopOnReply !== false);
      setPassos(
        (funnel.steps || []).length
          ? funnel.steps
              .slice()
              .sort((a, b) => a.position - b.position)
              .map((p) => ({
                channel: p.channel,
                delayMinutes: p.delayMinutes,
                unidade: unidadeDe(p.delayMinutes),
                body: p.body || "",
                subject: p.subject || "",
                templateName: p.templateName || "",
                templateLanguage: p.templateLanguage || "",
                templateVariables: lerVariaveis(p.templateVariables),
                mediaId: p.mediaId || null,
                active: p.active !== false,
              }))
          : [passoNovo(0)]
      );
    } else {
      setName("");
      setDescription("");
      setActive(true);
      setStopOnReply(true);
      setPassos([passoNovo(0)]);
    }
  }, [open, funnel]);

  const mudarPasso = (i, campos) =>
    setPassos((atual) =>
      atual.map((p, j) => (i === j ? { ...p, ...campos } : p))
    );

  const mudarPassoDoTemplate = (i, { templateName, language, templateVariables }) =>
    mudarPasso(i, {
      ...(templateName !== undefined ? { templateName } : {}),
      ...(language !== undefined ? { templateLanguage: language } : {}),
      ...(templateVariables !== undefined ? { templateVariables } : {}),
    });

  const handleSalvar = async () => {
    const errosDeVariavel = passos.flatMap((p, i) =>
      p.channel === "whatsapp" && p.templateName
        ? conferirVariaveisDoTemplate(p.templateVariables).map(
            (e) => `Passo ${i + 1}: ${e}`
          )
        : []
    );
    if (errosDeVariavel.length) {
      toast.warn(errosDeVariavel[0]);
      return;
    }
    setSalvando(true);

    try {
      const corpo = {
        name,
        description,
        active,
        stopOnReply,
        steps: passos.map(({ unidade, ...passo }) => passo),
      };

      if (funnel?.id) {
        await api.put(`/funnels/${funnel.id}`, corpo);
      } else {
        await api.post("/funnels", corpo);
      }

      toast.success("Funil salvo.");
      onSaved();
      onClose();
    } catch (err) {
      // O servidor devolve TODOS os erros de uma vez, numa frase só: um por
      // vez faria a pessoa salvar quatro vezes para achar os quatro.
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const emHoras = (minutos) => {
    const m = Number(minutos) || 0;
    if (m === 0) return "na hora";
    if (m < 60) return `${m} min depois`;
    const h = m / 60;
    if (h < 24) return `${Number.isInteger(h) ? h : h.toFixed(1)} h depois`;
    const d = h / 24;
    return `${Number.isInteger(d) ? d : d.toFixed(1)} dia(s) depois`;
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      <DialogTitle>{funnel ? "Editar funil" : "Novo funil"}</DialogTitle>

      <DialogContent dividers>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={7}>
            <TextField
              fullWidth
              size="small"
              variant="outlined"
              label="Nome do funil"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Grid>
          <Grid item xs={12} sm={5}>
            <FormControlLabel
              control={
                <Switch
                  color="primary"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                />
              }
              label="Ativo"
            />
            <FormControlLabel
              control={
                <Switch
                  color="primary"
                  checked={stopOnReply}
                  onChange={(e) => setStopOnReply(e.target.checked)}
                />
              }
              label="Parar se o cliente responder"
            />
          </Grid>
          <Grid item xs={12}>
            <TextField
              fullWidth
              size="small"
              variant="outlined"
              label="Descrição (opcional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Grid>
        </Grid>

        <Typography variant="subtitle2" style={{ marginTop: 20 }}>
          <strong>Passos</strong>
        </Typography>
        <Typography variant="caption" color="textSecondary" className={classes.ajuda}>
          O tempo de cada passo é contado do início do funil. O funil para
          sozinho quando o cliente responde, quando o card sai da coluna, e
          quando a janela de 24h da Meta fecha num passo sem template.
        </Typography>

        {passos.map((p, i) => (
          <Paper key={i} variant="outlined" className={classes.passo}>
            <div className={classes.cabecalhoDoPasso}>
              <span className={classes.numero}>
                Passo {i + 1} — {emHoras(p.delayMinutes)}
              </span>
              {passos.length > 1 && (
                <Tooltip title="Remover passo">
                  <IconButton
                    size="small"
                    aria-label={`Remover o passo ${i + 1}`}
                    onClick={() =>
                      setPassos((atual) => atual.filter((_, j) => j !== i))
                    }
                  >
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
            </div>

            <Grid container spacing={2}>
              <Grid item xs={12} sm={4}>
                <FormControl variant="outlined" size="small" fullWidth>
                  <InputLabel>Canal</InputLabel>
                  <Select
                    label="Canal"
                    value={p.channel}
                    onChange={(e) =>
                      mudarPasso(i, {
                        channel: e.target.value,
                        // Anexo e template só existem no WhatsApp: trocar de
                        // canal sem limpar deixaria um vínculo invisível que o
                        // servidor recusaria na hora de salvar.
                        ...(e.target.value === "whatsapp"
                          ? {}
                          : { mediaId: null, templateName: "", templateVariables: null }),
                      })
                    }
                  >
                    {(ligacaoIa || p.channel === CANAL_LIGACAO.key ? [...CANAIS, CANAL_LIGACAO] : CANAIS).map((c) => (
                      <MenuItem key={c.key} value={c.key}>
                        {c.label}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Grid>

              <Grid item xs={12} sm={4}>
                <div style={{ display: "flex", gap: 8 }}>
                  <TextField
                    fullWidth
                    size="small"
                    type="number"
                    variant="outlined"
                    label="Sai depois de"
                    inputProps={{ min: 0, step: 1 }}
                    // Mostra na unidade escolhida; um valor que não cabe
                    // inteiro (90 min em horas) aparece com decimal em vez de
                    // ser arredondado calado.
                    value={
                      Number(p.delayMinutes || 0) /
                      fatorDa(p.unidade || "min")
                    }
                    onChange={(e) =>
                      mudarPasso(i, {
                        delayMinutes: Math.round(
                          Math.max(0, Number(e.target.value) || 0) *
                            fatorDa(p.unidade || "min")
                        ),
                      })
                    }
                  />
                  <Select
                    variant="outlined"
                    margin="dense"
                    value={p.unidade || "min"}
                    onChange={(e) => {
                      // Trocar a unidade mantém o NÚMERO digitado: "3" em
                      // minutos virando dias passa a ser 3 dias, que é o que
                      // quem troca o seletor quer dizer.
                      const numero =
                        Number(p.delayMinutes || 0) /
                        fatorDa(p.unidade || "min");
                      mudarPasso(i, {
                        unidade: e.target.value,
                        delayMinutes: Math.round(
                          numero * fatorDa(e.target.value)
                        ),
                      });
                    }}
                    style={{ minWidth: 112 }}
                  >
                    {UNIDADES.map((u) => (
                      <MenuItem key={u.key} value={u.key}>
                        {u.label}
                      </MenuItem>
                    ))}
                  </Select>
                </div>
                <Typography
                  variant="caption"
                  color="textSecondary"
                  className={classes.ajuda}
                >
                  Contado a partir do início do funil (até 30 dias).
                </Typography>
              </Grid>

              {p.channel === "whatsapp" && (
                <Grid item xs={12} sm={4}>
                  <TemplateComVariaveis
                    mostrar="seletor"
                    label="Template (opcional)"
                    size="small"
                    margin="none"
                    templateName={p.templateName}
                    language={p.templateLanguage}
                    variaveis={p.templateVariables}
                    onChange={(m) => mudarPassoDoTemplate(i, m)}
                  />
                </Grid>
              )}

              {p.channel === CANAL_LIGACAO.key && (
                <Grid item xs={12} sm={4}>
                  <TextField
                    fullWidth
                    size="small"
                    variant="outlined"
                    label="Roteiro da ligação (opcional)"
                    placeholder="Ex.: Retomada"
                    value={p.subject}
                    onChange={(e) => mudarPasso(i, { subject: e.target.value })}
                    inputProps={{ maxLength: 60 }}
                    helperText="Nome do roteiro cadastrado na Ligação da IA do agente. Vazio = ligação de reagendamento."
                  />
                </Grid>
              )}

              {p.channel === "email" && (
                <Grid item xs={12} sm={4}>
                  <TextField
                    fullWidth
                    size="small"
                    variant="outlined"
                    label="Assunto"
                    value={p.subject}
                    onChange={(e) => mudarPasso(i, { subject: e.target.value })}
                  />
                </Grid>
              )}
            </Grid>

            {p.channel === "whatsapp" && p.templateName && (
              <TemplateComVariaveis
                mostrar="variaveis"
                templateName={p.templateName}
                language={p.templateLanguage}
                variaveis={p.templateVariables}
                onChange={(m) => mudarPassoDoTemplate(i, m)}
              />
            )}

            {p.channel === "sms" ? (
              <CampoDeSms
                value={p.body}
                onChange={(v) => mudarPasso(i, { body: v })}
              />
            ) : (
              <TextField
                fullWidth
                size="small"
                variant="outlined"
                label={
                  p.channel === "whatsapp"
                    ? "Mensagem"
                    : p.channel === CANAL_LIGACAO.key
                    ? "Objetivo da ligação"
                    : "Texto do e-mail"
                }
                multiline
                minRows={2}
                value={p.body}
                onChange={(e) => mudarPasso(i, { body: e.target.value })}
                helperText={
                  p.channel === CANAL_LIGACAO.key
                    ? "A assistente liga uma vez neste passo. Ex.: remarcar o horário perdido. Atendeu → o funil para; não atendeu → segue."
                    : "Use {{name}} para o nome do contato."
                }
              />
            )}

            {p.channel === "whatsapp" && (
              <MediaAssetPicker
                value={p.mediaId}
                onChange={(mediaId) => mudarPasso(i, { mediaId })}
              />
            )}

            {p.channel === "whatsapp" && p.templateName && p.mediaId && (
              <Typography variant="caption" color="error">
                Com template, o anexo não vai: a Meta só carrega imagem em
                template com header de mídia aprovado, e não aceita áudio.
              </Typography>
            )}
          </Paper>
        ))}

        <Button
          variant="outlined"
          color="primary"
          size="small"
          onClick={() =>
            setPassos((atual) => [...atual, passoNovo(atual.length)])
          }
        >
          Adicionar passo
        </Button>
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose} disabled={salvando}>
          Cancelar
        </Button>
        <Button
          variant="contained"
          color="primary"
          onClick={handleSalvar}
          disabled={salvando || !name.trim()}
        >
          {salvando ? "Salvando..." : "Salvar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default MessageFunnelModal;
