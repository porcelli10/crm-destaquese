import React, { useState, useEffect } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Tabs from "@material-ui/core/Tabs";
import Tab from "@material-ui/core/Tab";
import Typography from "@material-ui/core/Typography";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import MenuItem from "@material-ui/core/MenuItem";
import { toast } from "react-toastify";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import KanbanAutomationsPanel from "../KanbanAutomationsPanel";

/**
 * O que a coluna SIGNIFICA para os relatórios (09/10/2026). Antes o relatório
 * adivinhava pelo nome; "8 - PRONTO/ AGUARDANDO PAGAMENTO" é venda na IBTECH
 * e nenhum nome entregaria isso. Vazio = o relatório usa o nome como antes.
 */
const PAPEIS = [
  ["", "Nada em especial (o relatório olha o nome)"],
  ["scheduled", "Agendado — o cliente marcou horário/visita"],
  ["no_show", "Não compareceu — faltou ao agendamento"],
  ["quote", "Orçamento enviado — aguardando o cliente aprovar"],
  ["closed", "Fechamento — serviço/venda aprovado"],
  ["lost", "Perdido — não vai fechar"],
  ["other", "Outra coisa — ignorar o nome (não é nenhum dos acima)"],
];

const ColumnConfigModal = ({ open, onClose, tag, tags = [], onChanged }) => {
  const [tabIndex, setTabIndex] = useState(0);
  const [name, setName] = useState("");
  const [color, setColor] = useState("#682EE3");
  const [manterAgentePausado, setManterAgentePausado] = useState(false);
  const [papel, setPapel] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && tag) {
      setTabIndex(0);
      setName(tag.name || "");
      setColor(tag.color || "#682EE3");
      setManterAgentePausado(Boolean(tag.manterAgentePausado));
      setPapel(tag.papel || "");
    }
  }, [open, tag]);

  /*
   * A raia "Em aberto" (`tag.raia`) não é etiqueta: nome e cor moram no
   * FUNIL (`Pipelines.defaultLaneName/Color`). Ela não se exclui — é onde
   * fica o card sem coluna — e não tem a trava do agente, que é por etiqueta.
   */
  const handleSaveGeneral = async () => {
    if (!name.trim()) {
      toast.warn("Informe o nome da coluna.");
      return;
    }
    setSaving(true);
    try {
      if (tag.raia) {
        await api.put(`/pipelines/${tag.pipelineId}`, {
          defaultLaneName: name.trim(),
          defaultLaneColor: color,
        });
      } else {
        await api.put(`/tags/${tag.id}`, {
          name: name.trim(),
          color,
          kanban: 1,
          manterAgentePausado,
          papel,
        });
      }
      toast.success("Coluna atualizada!");
      if (onChanged) onChanged();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteColumn = async () => {
    if (!window.confirm("Excluir esta coluna? Os cards perdem esta etapa.")) return;
    try {
      await api.delete(`/tags/${tag.id}`);
      toast.success("Coluna excluída.");
      if (onChanged) onChanged();
      onClose();
    } catch (err) {
      toastError(err);
    }
  };

  if (!tag) return null;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        {tag.raia ? "Configurações da raia \"Em aberto\"" : "Configurações da Coluna"}
      </DialogTitle>
      <Tabs
        value={tabIndex}
        onChange={(e, v) => setTabIndex(v)}
        indicatorColor="primary"
        textColor="primary"
        variant="scrollable"
        scrollButtons="auto"
      >
        <Tab label="Configurações Gerais" />
        <Tab label="Automações" />
        <Tab label="Integrações" />
      </Tabs>
      <DialogContent dividers>
        {tabIndex === 0 && (
          <div>
            <TextField
              label="Nome da Coluna"
              value={name}
              onChange={(e) => setName(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
            />
            <TextField
              label="Cor"
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              variant="outlined"
              margin="dense"
              style={{ width: 100 }}
            />
            {tag.raia && (
              <Typography variant="body2" color="textSecondary" style={{ marginTop: 8 }}>
                É a raia onde fica todo card que não está em coluna nenhuma —
                por isso não se exclui. Nome e cor valem só neste funil. As
                automações "ao entrar" disparam quando um card é mandado para
                cá ou quando um card novo nasce no quadro pela API.
              </Typography>
            )}
            {!tag.raia && (
            <>
            <TextField
              select
              label="Esta coluna significa (relatórios, vendas e metas)"
              value={papel}
              onChange={(e) => setPapel(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              helperText="Relatórios › Taxa de agendamento, No-show, Taxa de fechamento e Perdidos leem isto antes do nome da coluna. Pode marcar mais de uma coluna com o mesmo papel."
            >
              {PAPEIS.map(([v, r]) => (
                <MenuItem key={v || "nada"} value={v}>{r}</MenuItem>
              ))}
            </TextField>
            <div style={{ marginTop: 16 }}>
              <FormControlLabel
                control={
                  <Switch
                    checked={manterAgentePausado}
                    onChange={(e) => setManterAgentePausado(e.target.checked)}
                    color="primary"
                  />
                }
                label="Manter o agente de IA pausado nesta coluna"
              />
              {/*
                O texto fica À VISTA, e não num tooltip: quem liga isto está
                decidindo que o robô não volta a falar com aquele cliente nem
                quando o atendimento for finalizado. Escondido atrás do mouse,
                o efeito só apareceria semanas depois, como "a IA parou de
                responder este contato".

                A segunda frase existe porque a expectativa natural está
                errada: isto IMPEDE a retomada, não pausa. Um lead que chega
                aqui com o agente ativo continua sendo respondido por ele — e
                quem marcar a coluna esperando silêncio abriria chamado. Quem
                pausa é a ação da aba Automações, e é para lá que a frase
                aponta em vez de duplicar a configuração aqui.
              */}
              <Typography
                variant="body2"
                color="textSecondary"
                style={{ marginLeft: 46, marginTop: -4 }}
              >
                Enquanto o card estiver aqui, nada despausa o agente — nem
                devolver para a fila, nem finalizar o atendimento, nem a
                automação "Retomar o agente de IA", nem a despausa por
                inatividade. Ele volta a responder quando o card sair desta
                coluna.
              </Typography>
              <Typography
                variant="body2"
                color="textSecondary"
                style={{ marginLeft: 46, marginTop: 8 }}
              >
                Isto não pausa o agente por si só: se ele ainda estiver ativo
                no atendimento, continua respondendo. Para calá-lo ao entrar na
                coluna, use a ação <strong>Pausar o agente de IA</strong> na aba
                Automações.
              </Typography>
            </div>

            <div style={{ marginTop: 24 }}>
              <Button color="secondary" onClick={handleDeleteColumn}>
                Excluir coluna
              </Button>
            </div>
            </>
            )}
          </div>
        )}

        {tabIndex === 1 && (
          <KanbanAutomationsPanel
            tagId={tag.raia ? null : tag.id}
            raia={tag.raia ? tag.pipelineId : null}
            tags={tags}
          />
        )}

        {tabIndex === 2 && (
          <Typography variant="body2" color="textSecondary">
            As integrações da coluna (cadência de tarefas, webhooks dedicados)
            entrarão aqui em breve. Por enquanto, use as automações do tipo
            "webhook" na aba Automações.
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary">
          Fechar
        </Button>
        {tabIndex === 0 && (
          <Button
            onClick={handleSaveGeneral}
            color="primary"
            variant="contained"
            disabled={saving}
          >
            Salvar
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default ColumnConfigModal;
