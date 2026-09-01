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
import Checkbox from "@material-ui/core/Checkbox";
import ListItemText from "@material-ui/core/ListItemText";
import Typography from "@material-ui/core/Typography";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import IconButton from "@material-ui/core/IconButton";
import Paper from "@material-ui/core/Paper";
import Divider from "@material-ui/core/Divider";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import FormGroup from "@material-ui/core/FormGroup";
import Box from "@material-ui/core/Box";
import CampoDeSms from "./CampoDeSms";

import { toast } from "react-toastify";
import api from "../../services/api";
import toastError from "../../errors/toastError";

const TRIGGER_TYPES = [
  { value: "on_enter", label: "Entrada no Card" },
  { value: "on_leave", label: "Saída do Card" },
  { value: "idle_column", label: "Tempo na Coluna" },
  { value: "recurring", label: "Execução recorrente", soon: true },
  { value: "recurring_column", label: "Tempo Recorrente na Coluna", soon: true },
  { value: "message_received", label: "Mensagem Recebida", soon: true },
  { value: "no_interaction", label: "Sem Interação" },
];

const ACTION_TYPES = [
  { value: "message", label: "Enviar Mensagem" },
  { value: "sms", label: "Enviar SMS" },
  { value: "template", label: "Enviar Template de Mensagem" },
  { value: "move_column", label: "Mudar de Coluna" },
  { value: "add_tag", label: "Adicionar Tag" },
  { value: "remove_tag", label: "Remover Tag" },
  { value: "assign_user", label: "Vincular Responsável" },
  { value: "notify", label: "Avisar no painel (popup)" },
  { value: "agent_pause", label: "Pausar o agente de IA" },
  { value: "agent_resume", label: "Retomar o agente de IA" },
  { value: "create_activity", label: "Criar Atividade" },
  { value: "delay", label: "Aguardar (Delay)" },
  { value: "meta_audience", label: "Enviar para público da Meta" },
  { value: "cadence", label: "Cadência multicanal (WhatsApp, SMS e e-mail)" },
];

/** Os canais que a cadência aceita, com o nome que a pessoa lê. */
const CANAIS_DA_CADENCIA = [
  { key: "whatsapp", label: "WhatsApp" },
  { key: "sms", label: "SMS" },
  { key: "email", label: "E-mail" },
];

/**
 * O editor da cadência: quais canais, com que texto e com quanto de atraso.
 *
 * O template é um campo de TEXTO e não uma lista, ao contrário da campanha: a
 * automação é da COLUNA, não de uma conexão, então na hora de configurar não
 * se sabe por qual número o card vai sair — e listar os templates de uma
 * conexão que talvez não seja a dele apontaria para o nome errado. É a mesma
 * escolha que a ação "Enviar Template" ao lado já fazia.
 */
const EditorDeCadencia = ({ canais, onChange }) => {
  const marcado = (key) => canais.find((c) => c.channel === key);

  const alternar = (key) => {
    if (marcado(key)) {
      onChange(canais.filter((c) => c.channel !== key));
      return;
    }

    /*
     * O primeiro canal sai na hora; os seguintes ganham uma sugestão de
     * intervalo. Zero em todos faria os três saírem no mesmo minuto, que é
     * exatamente o que a cadência existe para evitar.
     */
    onChange([
      ...canais,
      {
        channel: key,
        delayMinutes: canais.length === 0 ? 0 : canais.length * 60,
        message: "",
        subject: "",
        templateName: "",
        templateLanguage: "",
      },
    ]);
  };

  const mudar = (key, campo, valor) =>
    onChange(
      canais.map((c) => (c.channel === key ? { ...c, [campo]: valor } : c))
    );

  return (
    <div>
      <FormGroup row>
        {CANAIS_DA_CADENCIA.map((c) => (
          <FormControlLabel
            key={c.key}
            control={
              <Checkbox
                color="primary"
                checked={Boolean(marcado(c.key))}
                onChange={() => alternar(c.key)}
              />
            }
            label={c.label}
          />
        ))}
      </FormGroup>

      {canais.length === 0 && (
        <Typography variant="body2" color="textSecondary">
          Escolha ao menos um canal.
        </Typography>
      )}

      {canais
        .slice()
        .sort((a, b) => (a.delayMinutes || 0) - (b.delayMinutes || 0))
        .map((c) => (
          <Box key={c.channel} mt={1} p={1.5} border={1} borderColor="divider" borderRadius={6}>
            <Typography variant="subtitle2">
              {CANAIS_DA_CADENCIA.find((x) => x.key === c.channel)?.label}
            </Typography>

            <TextField
              label="Sai depois de (minutos)"
              type="number"
              value={c.delayMinutes}
              onChange={(e) => mudar(c.channel, "delayMinutes", e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              helperText={
                Number(c.delayMinutes) > 0
                  ? "contado a partir da entrada do card na coluna"
                  : "sai assim que o card entra"
              }
            />

            {c.channel === "whatsapp" && (
              <>
                <TextField
                  label="Nome do template (opcional)"
                  value={c.templateName || ""}
                  onChange={(e) => mudar(c.channel, "templateName", e.target.value)}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  helperText="Com template, sai mesmo com a janela de 24h fechada — e abre uma conversa cobrada. Sem ele, vale o texto abaixo, que só sai dentro da janela."
                />

                <TextField
                  label="Texto (quando não houver template)"
                  value={c.message || ""}
                  onChange={(e) => mudar(c.channel, "message", e.target.value)}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  multiline
                  minRows={2}
                  helperText="Use {{name}} para o nome do contato."
                />
              </>
            )}

            {c.channel === "sms" && (
              <CampoDeSms
                value={c.message}
                onChange={(texto) => mudar(c.channel, "message", texto)}
              />
            )}

            {c.channel === "email" && (
              <>
                <TextField
                  label="Assunto"
                  value={c.subject || ""}
                  onChange={(e) => mudar(c.channel, "subject", e.target.value)}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                />

                <TextField
                  label="Texto do e-mail"
                  value={c.message || ""}
                  onChange={(e) => mudar(c.channel, "message", e.target.value)}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  multiline
                  minRows={3}
                />
              </>
            )}
          </Box>
        ))}
    </div>
  );
};


const isTimeTrigger = (t) =>
  ["idle_column", "no_interaction", "recurring_column"].includes(t);

const AutomationBuilderModal = ({
  open,
  onClose,
  tagId,
  tags = [],
  automation,
  onSaved,
}) => {
  const [active, setActive] = useState(true);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [retroactive, setRetroactive] = useState(false);
  const [intervalActive, setIntervalActive] = useState(true);
  const [intervalValue, setIntervalValue] = useState(30);
  const [intervalUnit, setIntervalUnit] = useState("segundos");
  const [respectBusinessHours, setRespectBusinessHours] = useState(false);
  const [triggers, setTriggers] = useState([{ type: "on_enter" }]);
  const [actions, setActions] = useState([{ type: "message", body: "" }]);
  const [users, setUsers] = useState([]);
  const [publicosMeta, setPublicosMeta] = useState([]);
  const [motivoPublicos, setMotivoPublicos] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    // usuários para "Vincular Responsável"
    api
      .get("/users/", { params: { pageNumber: 1 } })
      .then(({ data }) => setUsers(data?.users || data || []))
      .catch(() => setUsers([]));

    // Públicos da Meta para "Enviar para público da Meta". A rota nunca dá
    // 500: quando não dá para listar, ela devolve o MOTIVO, e é ele que a
    // tela escreve embaixo do seletor.
    api
      .get("/meta-ads/custom-audiences")
      .then(({ data }) => {
        setPublicosMeta(data?.publicos || []);
        setMotivoPublicos(data?.motivo || "");
      })
      .catch(() => {
        setPublicosMeta([]);
        setMotivoPublicos(
          "Não foi possível consultar os públicos da Meta agora."
        );
      });

    if (automation) {
      setActive(automation.active !== false);
      setName(automation.name || "");
      setDescription(automation.description || "");
      let s = {};
      try {
        s = automation.settings ? JSON.parse(automation.settings) : {};
      } catch (e) {
        s = {};
      }
      setRetroactive(!!s.retroactive);
      setIntervalActive(s.intervalActive !== false);
      setIntervalValue(s.intervalValue || 30);
      setIntervalUnit(s.intervalUnit || "segundos");
      setRespectBusinessHours(!!s.respectBusinessHours);
      try {
        setTriggers(JSON.parse(automation.triggers) || [{ type: "on_enter" }]);
      } catch (e) {
        setTriggers([{ type: "on_enter" }]);
      }
      try {
        setActions(JSON.parse(automation.actions) || [{ type: "message", body: "" }]);
      } catch (e) {
        setActions([{ type: "message", body: "" }]);
      }
    } else {
      setActive(true);
      setName("");
      setDescription("");
      setRetroactive(false);
      setIntervalActive(true);
      setIntervalValue(30);
      setIntervalUnit("segundos");
      setRespectBusinessHours(false);
      setTriggers([{ type: "on_enter" }]);
      setActions([{ type: "message", body: "" }]);
    }
  }, [open, automation]);

  const updateTrigger = (i, patch) =>
    setTriggers((prev) => prev.map((t, idx) => (idx === i ? { ...t, ...patch } : t)));
  const updateAction = (i, patch) =>
    setActions((prev) => prev.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));

  const otherTags = tags.filter((t) => String(t.id) !== String(tagId));

  const handleSave = async () => {
    if (!name.trim()) {
      toast.warn("Dê um nome à automação.");
      return;
    }
    if (!triggers.length || !actions.length) {
      toast.warn("Adicione ao menos um gatilho e uma ação.");
      return;
    }
    setSaving(true);
    const payload = {
      tagId,
      name: name.trim(),
      description: description.trim(),
      active,
      triggers,
      actions,
      settings: {
        retroactive,
        intervalActive,
        intervalValue: Number(intervalValue),
        intervalUnit,
        respectBusinessHours,
      },
    };
    try {
      if (automation) {
        await api.put(`/kanban-automations/${automation.id}`, payload);
      } else {
        await api.post("/kanban-automations", payload);
      }
      toast.success("Automação salva!");
      if (onSaved) onSaved();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  const renderActionConfig = (a, i) => {
    const meta = ACTION_TYPES.find((x) => x.value === a.type);
    if (meta?.soon) {
      return (
        <Typography variant="caption" color="textSecondary">
          Configuração desta ação estará disponível em breve.
        </Typography>
      );
    }
    switch (a.type) {
      case "message":
        return (
          <TextField
            label="Mensagem"
            value={a.body || ""}
            onChange={(e) => updateAction(i, { body: e.target.value })}
            variant="outlined"
            margin="dense"
            fullWidth
            multiline
            minRows={2}
            helperText="Use {{name}} para o nome do contato."
          />
        );
      case "cadence":
        return (
          <>
            {/*
              A cadência é a única ação com atraso DE VERDADE. O "delay" que
              existe logo abaixo é um sleep dentro da execução: ele segura o
              processo, e só serve para separar duas mensagens por segundos.
            */}
            <EditorDeCadencia
              canais={Array.isArray(a.channels) ? a.channels : []}
              onChange={(canais) => updateAction(i, { channels: canais })}
            />

            <FormControlLabel
              control={
                <Switch
                  color="primary"
                  checked={a.pararSeResponder !== false}
                  onChange={(e) =>
                    updateAction(i, { pararSeResponder: e.target.checked })
                  }
                />
              }
              label="Parar se o cliente responder"
            />

            <Typography variant="body2" color="textSecondary">
              O que ainda não disparou também para quando o card sai desta
              coluna — arrastar o card é o botão de cancelar.
            </Typography>
          </>
        );
      case "sms":
        return (
          <CampoDeSms
            value={a.body}
            onChange={(texto) => updateAction(i, { body: texto })}
          />
        );
      case "template":
        return (
          <>
            <TextField
              label="Nome do template"
              value={a.templateName || ""}
              onChange={(e) => updateAction(i, { templateName: e.target.value })}
              variant="outlined"
              margin="dense"
              fullWidth
            />
            <TextField
              label="Idioma"
              value={a.languageCode || "pt_BR"}
              onChange={(e) => updateAction(i, { languageCode: e.target.value })}
              variant="outlined"
              margin="dense"
              fullWidth
            />
          </>
        );
      case "move_column":
        return (
          <FormControl variant="outlined" margin="dense" fullWidth>
            <InputLabel>Coluna de destino</InputLabel>
            <Select
              value={a.targetTagId || ""}
              onChange={(e) => updateAction(i, { targetTagId: e.target.value })}
              label="Coluna de destino"
            >
              {otherTags.map((t) => (
                <MenuItem key={t.id} value={t.id}>
                  {t.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        );
      case "add_tag":
      case "remove_tag":
        return (
          <FormControl variant="outlined" margin="dense" fullWidth>
            <InputLabel>Tag</InputLabel>
            <Select
              value={a.tagId || ""}
              onChange={(e) => updateAction(i, { tagId: e.target.value })}
              label="Tag"
            >
              {tags.map((t) => (
                <MenuItem key={t.id} value={t.id}>
                  {t.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        );
      case "meta_audience":
        return (
          <>
            <FormControl variant="outlined" margin="dense" fullWidth>
              <InputLabel>Público personalizado</InputLabel>
              <Select
                value={a.audienceId || ""}
                onChange={(e) =>
                  updateAction(i, { audienceId: e.target.value })
                }
                label="Público personalizado"
                disabled={!publicosMeta.length}
              >
                {publicosMeta.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.name}
                    {typeof p.approximate_count_lower_bound === "number"
                      ? ` — ~${p.approximate_count_lower_bound} pessoas`
                      : ""}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <Typography variant="caption" display="block" color="textSecondary">
              {/*
                O motivo vem do servidor porque as causas pedem ações
                diferentes: conectar a integração, aprovar `ads_management` ou
                aceitar os Termos de Públicos Personalizados. Um seletor vazio
                não distingue nenhuma delas.
              */}
              {motivoPublicos ||
                "O contato entra neste público quando o card cair nesta coluna. " +
                  "Telefone, e-mail e nome vão criptografados (SHA-256) — a Meta " +
                  "nunca recebe o dado em claro. O público é criado e organizado " +
                  "no Gerenciador de Públicos da Meta; aqui você só escolhe."}
            </Typography>
          </>
        );
      case "agent_pause":
      case "agent_resume": {
        const pausando = a.type === "agent_pause";
        return (
          <Typography
            variant="caption"
            display="block"
            color="textSecondary"
          >
            {pausando
              ? "O agente de IA para de responder ESTE contato quando o card cair nesta coluna. O atendimento não muda de dono nem de aba — só o robô se cala."
              : "O agente de IA volta a responder ESTE contato quando o card cair nesta coluna."}
            {" "}
            {/* A ordem vai para o agente da CONEXÃO deste atendimento: numa
                empresa com dois agentes, pausar o errado calaria um contato
                que não é dele e deixaria o certo respondendo. */}
            Vale para o agente da conexão deste atendimento. Se essa conexão
            não tiver um agente configurado em Configurações &rsaquo; Opções
            &rsaquo; Automação (IA), a ação não faz nada e o motivo fica no
            log.
            {" "}
            {/* Dito aqui porque a ausência da etiqueta lê como "não
                funcionou": por este caminho o agente não a aplica — só o
                caminho dos eventos de ticket faz isso. */}
            A etiqueta &quot;IA Pausada&quot; não é aplicada por aqui — quem
            mostra o estado é a própria coluna.
          </Typography>
        );
      }
      case "notify": {
        /*
         * `userIds` e a lista; `userId` sozinho e aceito na leitura porque e
         * o formato que se escreve a mao ao copiar a acao de atribuir.
         * Gravando, sempre a lista.
         */
        const escolhidos = Array.isArray(a.userIds)
          ? a.userIds
          : a.userId
          ? [a.userId]
          : [];
        const ehEscolhido = (u) =>
          escolhidos.map(Number).includes(Number(u.id));

        return (
          <>
            <FormControl variant="outlined" margin="dense" fullWidth>
              <InputLabel>Avisar</InputLabel>
              <Select
                multiple
                value={escolhidos}
                onChange={(e) => updateAction(i, { userIds: e.target.value })}
                label="Avisar"
                renderValue={(sel) =>
                  users
                    .filter((u) => sel.map(Number).includes(Number(u.id)))
                    .map((u) => u.name)
                    .join(", ")
                }
              >
                {users.map((u) => (
                  <MenuItem key={u.id} value={u.id}>
                    <Checkbox color="primary" checked={ehEscolhido(u)} />
                    <ListItemText primary={u.name} />
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField
              label="Texto do aviso (opcional)"
              value={a.body || ""}
              onChange={(e) => updateAction(i, { body: e.target.value })}
              variant="outlined"
              margin="dense"
              fullWidth
              multiline
              minRows={2}
              helperText={
                a.body
                  ? "Este texto substitui o padrão."
                  : "Em branco, o aviso diz: Card entrou em <nome da coluna>."
              }
            />
            <Typography
              variant="caption"
              display="block"
              color="textSecondary"
            >
              {/* A diferença para a ação vizinha é a razão de esta existir:
                  atribuir muda o dono, joga o card na aba Equipe daquela
                  pessoa e PAUSA o agente de IA. Quem só quer ser avisado
                  pagava por três efeitos que não pediu. */}
              Só avisa. Não muda o responsável, não move o card de aba e não
              pausa o agente de IA — para isso existe &quot;Vincular
              Responsável&quot;. Quem estiver com o painel fechado na hora não
              vê o popup.
            </Typography>
          </>
        );
      }
      case "assign_user":
        return (
          <>
            <FormControl variant="outlined" margin="dense" fullWidth>
              <InputLabel>Responsável</InputLabel>
              <Select
                value={a.userId || ""}
                onChange={(e) => updateAction(i, { userId: e.target.value })}
                label="Responsável"
              >
                {users.map((u) => (
                  <MenuItem key={u.id} value={u.id}>
                    {u.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            {/* Ausente = ligado: as automações salvas antes desta caixa
                existir não têm o campo, e silenciá-las seria mudar o
                comportamento delas sem ninguém pedir. */}
            <FormControlLabel
              control={
                <Switch
                  checked={a.notify !== false}
                  onChange={(e) =>
                    updateAction(i, { notify: e.target.checked })
                  }
                  color="primary"
                />
              }
              label="Avisar o responsável com um popup no painel"
            />
            <Typography
              variant="caption"
              display="block"
              color="textSecondary"
            >
              O atendimento sai de FixIA e vai para a aba Equipe dele, e o
              agente de IA é pausado nessa conversa.
            </Typography>
          </>
        );
      case "delay":
        return (
          <TextField
            label="Aguardar (segundos)"
            type="number"
            value={a.seconds || ""}
            onChange={(e) => updateAction(i, { seconds: e.target.value })}
            variant="outlined"
            margin="dense"
            fullWidth
            helperText="Máximo de 300s (5 min)."
          />
        );
      case "create_activity":
        return (
          <>
            <TextField
              label="Descrição da atividade"
              value={a.body || ""}
              onChange={(e) => updateAction(i, { body: e.target.value })}
              variant="outlined"
              margin="dense"
              fullWidth
            />
            <TextField
              label="Em quantos minutos"
              type="number"
              value={a.minutes || 60}
              onChange={(e) => updateAction(i, { minutes: e.target.value })}
              variant="outlined"
              margin="dense"
              fullWidth
            />
          </>
        );
      default:
        return null;
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>{automation ? "Editar Automação" : "Nova Automação"}</span>
          <FormControlLabel
            control={
              <Switch color="primary" checked={active} onChange={(e) => setActive(e.target.checked)} />
            }
            label="Ativo"
          />
        </div>
      </DialogTitle>
      <DialogContent dividers>
        <TextField
          label="Nome da Automação"
          value={name}
          onChange={(e) => setName(e.target.value)}
          variant="outlined"
          margin="dense"
          fullWidth
          required
        />
        <TextField
          label="Descrição"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          variant="outlined"
          margin="dense"
          fullWidth
          multiline
          minRows={2}
        />

        <FormControlLabel
          control={
            <Switch color="primary" checked={retroactive} onChange={(e) => setRetroactive(e.target.checked)} />
          }
          label="Executar retroativamente (em breve)"
        />

        <Paper variant="outlined" style={{ padding: 12, marginTop: 8 }}>
          <FormControlLabel
            control={
              <Switch color="primary" checked={intervalActive} onChange={(e) => setIntervalActive(e.target.checked)} />
            }
            label="Intervalo entre Execuções"
          />
          {intervalActive && (
            <div style={{ display: "flex", gap: 8 }}>
              <TextField
                label="Intervalo"
                type="number"
                value={intervalValue}
                onChange={(e) => setIntervalValue(e.target.value)}
                variant="outlined"
                margin="dense"
                style={{ width: 120 }}
              />
              <FormControl variant="outlined" margin="dense" style={{ width: 160 }}>
                <InputLabel>Unidade</InputLabel>
                <Select value={intervalUnit} onChange={(e) => setIntervalUnit(e.target.value)} label="Unidade">
                  <MenuItem value="segundos">Segundos</MenuItem>
                  <MenuItem value="minutos">Minutos</MenuItem>
                  <MenuItem value="horas">Horas</MenuItem>
                </Select>
              </FormControl>
            </div>
          )}
          <FormControlLabel
            control={
              <Switch
                color="primary"
                checked={respectBusinessHours}
                onChange={(e) => setRespectBusinessHours(e.target.checked)}
              />
            }
            label="Respeitar horário de expediente (em breve)"
          />
        </Paper>

        <Divider style={{ margin: "16px 0" }} />

        {/* GATILHOS */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Typography variant="subtitle2">GATILHOS</Typography>
          <Button size="small" color="primary" onClick={() => setTriggers((p) => [...p, { type: "on_enter" }])}>
            + Adicionar Gatilho
          </Button>
        </div>
        {triggers.map((t, i) => (
          <Paper key={i} variant="outlined" style={{ padding: 8, marginTop: 6 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <FormControl variant="outlined" margin="dense" fullWidth>
                <InputLabel>Tipo de Gatilho</InputLabel>
                <Select value={t.type} onChange={(e) => updateTrigger(i, { type: e.target.value })} label="Tipo de Gatilho">
                  {TRIGGER_TYPES.map((tt) => (
                    <MenuItem key={tt.value} value={tt.value}>
                      {tt.label}
                      {tt.soon ? " (em breve)" : ""}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <IconButton aria-label="Remover" size="small" onClick={() => setTriggers((p) => p.filter((_, idx) => idx !== i))}>
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </div>
            {isTimeTrigger(t.type) && (
              <TextField
                label="Dias"
                type="number"
                value={t.days || ""}
                onChange={(e) => updateTrigger(i, { days: e.target.value })}
                variant="outlined"
                margin="dense"
              />
            )}
          </Paper>
        ))}

        <Divider style={{ margin: "16px 0" }} />

        {/* AÇÕES */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Typography variant="subtitle2">AÇÕES</Typography>
          <Button size="small" color="primary" onClick={() => setActions((p) => [...p, { type: "message", body: "" }])}>
            + Adicionar Ação
          </Button>
        </div>
        <Typography variant="caption" color="textSecondary">
          As mensagens têm um atraso de segurança entre si para evitar bloqueios.
        </Typography>
        {actions.map((a, i) => (
          <Paper key={i} variant="outlined" style={{ padding: 8, marginTop: 6 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <FormControl variant="outlined" margin="dense" fullWidth>
                <InputLabel>Tipo de Ação</InputLabel>
                <Select value={a.type} onChange={(e) => updateAction(i, { type: e.target.value })} label="Tipo de Ação">
                  {ACTION_TYPES.map((at) => (
                    <MenuItem key={at.value} value={at.value}>
                      {at.label}
                      {at.soon ? " (em breve)" : ""}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <IconButton aria-label="Remover" size="small" onClick={() => setActions((p) => p.filter((_, idx) => idx !== i))}>
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </div>
            {renderActionConfig(a, i)}
          </Paper>
        ))}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary" disabled={saving}>
          Cancelar
        </Button>
        <Button onClick={handleSave} color="primary" variant="contained" disabled={saving}>
          Salvar
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default AutomationBuilderModal;
