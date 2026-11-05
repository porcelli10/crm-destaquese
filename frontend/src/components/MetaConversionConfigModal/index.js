import React, { useState, useEffect, useCallback } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Switch from "@material-ui/core/Switch";
import Tabs from "@material-ui/core/Tabs";
import Tab from "@material-ui/core/Tab";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import MenuItem from "@material-ui/core/MenuItem";
import EditOutlinedIcon from "@material-ui/icons/EditOutlined";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";
import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  ajuda: {
    fontSize: "0.78rem",
    lineHeight: 1.55,
    color: theme.palette.type === "light" ? "#6B6B6B" : theme.palette.tintaSuave,
    marginBottom: theme.spacing(1.5),
  },
  estado: {
    fontSize: "0.78rem",
    lineHeight: 1.5,
    padding: theme.spacing(1, 1.25),
    borderRadius: 6,
    marginTop: theme.spacing(1.5),
  },
  ok: {
    borderLeft: "3px solid #3FA45B",
    backgroundColor:
      theme.palette.type === "light" ? "#F0F7F2" : "rgba(63,164,91,0.12)",
  },
  erro: {
    borderLeft: "3px solid #D14343",
    backgroundColor:
      theme.palette.type === "light" ? "#FBF1F1" : "rgba(209,67,67,0.12)",
  },
  barra: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    margin: theme.spacing(1.5, 0, 1),
  },
  abas: { marginBottom: theme.spacing(1.5), minHeight: 36 },
  celulaErro: { color: "#D14343", fontSize: "0.75rem", maxWidth: 320 },
  chip: {
    fontSize: "0.7rem",
    fontWeight: 600,
    padding: "2px 8px",
    borderRadius: 10,
  },
}));

const formatDate = (s) =>
  s
    ? new Date(s).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

const ORIGENS = {
  venda: "Venda (card fechado)",
  agendamento: "Agendamento",
  automacao: "Automação",
  teste: "Teste",
};

const FORMULARIO_VAZIO = {
  id: null,
  name: "",
  datasetId: "",
  active: true,
  defaultValue: "",
  sendMode: "whatsapp",
  hasToken: false,
};

/**
 * Os destinos (pixels) das conversões e o registro de cada evento enviado.
 *
 * A empresa pode ter vários pixels: a ação "Disparar conversão" da automação
 * escolhe para quais cada evento vai. O envio automático da venda e do
 * agendamento usa o PRIMEIRO pixel ativo.
 *
 * O token nunca volta do servidor — por isso o campo fica vazio na edição e
 * só é enviado quando o admin cola um novo.
 */
const MetaConversionConfigModal = ({ open, onClose, onSaved }) => {
  const classes = useStyles();

  const [aba, setAba] = useState(0);
  const [pixels, setPixels] = useState([]);
  const [form, setForm] = useState(null); // null = lista; objeto = editando
  const [token, setToken] = useState("");
  // Só para o botão Testar: nunca é gravado, senão as conversões reais iriam
  // para "Eventos de teste" e a trava as daria como enviadas.
  const [codigoTeste, setCodigoTeste] = useState("");
  const [resultadoTeste, setResultadoTeste] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  const [logs, setLogs] = useState([]);
  const [filtroLog, setFiltroLog] = useState("todos");
  const [paginaLog, setPaginaLog] = useState(1);
  const [temMaisLogs, setTemMaisLogs] = useState(false);
  const [totalLogs, setTotalLogs] = useState(0);

  const carregarPixels = useCallback(async () => {
    try {
      const { data } = await api.get("/meta-ads/conversion-configs");
      setPixels(Array.isArray(data) ? data : []);
    } catch (err) {
      setPixels([]);
    }
  }, []);

  const carregarLogs = useCallback(async (status, pagina) => {
    try {
      const { data } = await api.get("/meta-ads/conversion-logs", {
        params: { status: status === "todos" ? undefined : status, pageNumber: pagina },
      });
      setLogs((prev) => (pagina === 1 ? data.logs : [...prev, ...data.logs]));
      setTemMaisLogs(Boolean(data.hasMore));
      setTotalLogs(data.count || 0);
    } catch (err) {
      toastError(err);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setAba(0);
    setForm(null);
    setToken("");
    setResultadoTeste(null);
    setCodigoTeste("");
    carregarPixels();
  }, [open, carregarPixels]);

  useEffect(() => {
    if (!open || aba !== 1) return;
    carregarLogs(filtroLog, paginaLog);
  }, [open, aba, filtroLog, paginaLog, carregarLogs]);

  const abrirForm = (pixel) => {
    setToken("");
    setResultadoTeste(null);
    setForm(
      pixel
        ? {
            id: pixel.id,
            name: pixel.name || "",
            datasetId: pixel.datasetId || "",
            active: pixel.active !== false,
            defaultValue: pixel.defaultValue ? String(pixel.defaultValue) : "",
            sendMode: pixel.sendMode === "crm" ? "crm" : "whatsapp",
            hasToken: Boolean(pixel.hasToken),
            lastError: pixel.lastError,
            lastEventAt: pixel.lastEventAt,
          }
        : { ...FORMULARIO_VAZIO }
    );
  };

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const handleTestar = async () => {
    setOcupado(true);
    try {
      const url = form.id
        ? `/meta-ads/conversion-configs/${form.id}/test`
        : "/meta-ads/conversion-configs/test";
      const { data } = await api.post(url, {
        datasetId: form.datasetId,
        accessToken: token || undefined,
        testEventCode: codigoTeste.trim() || undefined,
        sendMode: form.sendMode,
      });
      // Na tela e não num toast: a mensagem da Meta é longa e diz o que fazer.
      setResultadoTeste(data);
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const handleSalvar = async () => {
    setOcupado(true);
    try {
      const corpo = {
        name: form.name,
        datasetId: form.datasetId,
        accessToken: token || undefined,
        active: form.active,
        defaultValue: form.defaultValue,
        sendMode: form.sendMode,
      };
      if (form.id) await api.put(`/meta-ads/conversion-configs/${form.id}`, corpo);
      else await api.post("/meta-ads/conversion-configs", corpo);

      toast.success("Pixel salvo!");
      setForm(null);
      setToken("");
      await carregarPixels();
      onSaved && onSaved();
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const handleRemover = async (pixel) => {
    if (
      !window.confirm(
        `Remover o pixel "${pixel.name || pixel.datasetId}"? Automações que enviam para ele deixam de enviar. Os logs já gravados continuam.`
      )
    ) {
      return;
    }
    try {
      await api.delete(`/meta-ads/conversion-configs/${pixel.id}`);
      toast.success("Pixel removido.");
      await carregarPixels();
      onSaved && onSaved();
    } catch (err) {
      toastError(err);
    }
  };

  const renderLista = () => (
    <>
      <div className={classes.barra}>
        <Typography className={classes.ajuda} style={{ margin: 0 }}>
          {pixels.length
            ? `${pixels.length} pixel(s). A venda e o agendamento automáticos usam o primeiro ativo; a ação "Disparar conversão" da automação escolhe quais.`
            : "Nenhum pixel cadastrado. Informe o dataset e o token do Gerenciador de Eventos."}
        </Typography>
        <Button color="primary" variant="contained" size="small" onClick={() => abrirForm(null)}>
          Adicionar pixel
        </Button>
      </div>

      {pixels.length > 0 && (
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Nome</TableCell>
              <TableCell>Dataset</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Último envio</TableCell>
              <TableCell align="right">Ações</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {pixels.map((p) => (
              <TableRow key={p.id}>
                <TableCell>{p.name || "—"}</TableCell>
                <TableCell>
                  {p.datasetId}
                  {p.sendMode === "crm" ? " · CRM" : ""}
                </TableCell>
                <TableCell>
                  {p.active ? "Ativo" : "Desligado"}
                  {p.lastError && (
                    <div className={classes.celulaErro} title={p.lastError}>
                      Última tentativa falhou
                    </div>
                  )}
                </TableCell>
                <TableCell>{formatDate(p.lastEventAt) || "—"}</TableCell>
                <TableCell align="right">
                  <Tooltip title="Editar">
                    <IconButton size="small" aria-label="Editar pixel" onClick={() => abrirForm(p)}>
                      <EditOutlinedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Remover">
                    <IconButton size="small" aria-label="Remover pixel" onClick={() => handleRemover(p)}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );

  const renderForm = () => (
    <>
      <Typography className={classes.ajuda}>
        Informe o dataset (pixel) e o token de acesso gerados no{" "}
        <strong>Gerenciador de Eventos</strong>.
      </Typography>

      <TextField
        label="Nome do pixel"
        value={form.name}
        onChange={(e) => set({ name: e.target.value })}
        variant="outlined"
        margin="dense"
        fullWidth
        placeholder="Ex.: Conversão venda"
      />

      <TextField
        label="Id do dataset (pixel)"
        value={form.datasetId}
        onChange={(e) => set({ datasetId: e.target.value })}
        variant="outlined"
        margin="dense"
        fullWidth
        placeholder="Ex.: 123456789012345"
      />

      <TextField
        label="Token de acesso"
        value={token}
        onChange={(e) => setToken(e.target.value)}
        variant="outlined"
        margin="dense"
        fullWidth
        type="password"
        placeholder={
          form.hasToken
            ? "Guardado — preencha só para substituir"
            : "Cole o token do Gerenciador de Eventos"
        }
        helperText="O token nunca é devolvido pela tela. Deixe em branco para manter o atual."
      />

      <TextField
        select
        label="Tipo de envio"
        value={form.sendMode}
        onChange={(e) => set({ sendMode: e.target.value })}
        variant="outlined"
        margin="dense"
        fullWidth
        helperText={
          form.sendMode === "crm"
            ? 'Evento de CRM, casado por telefone/e-mail do contato. Use quando o pixel NÃO está vinculado à conta do WhatsApp. O agendamento vai como "Concluir cadastro".'
            : "Evento de conversa do WhatsApp (padrão). Exige o pixel/dataset vinculado à conta do WhatsApp Business."
        }
      >
        <MenuItem value="whatsapp">WhatsApp (conversa)</MenuItem>
        <MenuItem value="crm">CRM (telefone/e-mail)</MenuItem>
      </TextField>

      <TextField
        label="Valor médio da venda (R$)"
        value={form.defaultValue}
        onChange={(e) => set({ defaultValue: e.target.value.replace(/[^0-9.,]/g, "") })}
        variant="outlined"
        margin="dense"
        fullWidth
        placeholder="Ex.: 350"
        helperText="Usado quando o card vai para a coluna de fechamento SEM valor lançado. Vazio = só envia a venda com valor no card."
      />

      <TextField
        label="Código de teste (opcional)"
        value={codigoTeste}
        onChange={(e) => setCodigoTeste(e.target.value)}
        variant="outlined"
        margin="dense"
        fullWidth
        placeholder="Ex.: TEST12345"
        helperText="Gerenciador de Eventos > Eventos de teste. Com ele, o botão Testar manda um evento de agendamento que só aparece lá e não afeta a campanha. Não é salvo."
      />

      <FormControlLabel
        control={
          <Switch
            color="primary"
            checked={form.active}
            onChange={(e) => set({ active: e.target.checked })}
          />
        }
        label="Pixel ativo"
      />

      {resultadoTeste && (
        <div className={`${classes.estado} ${resultadoTeste.ok ? classes.ok : classes.erro}`}>
          <strong>Teste:</strong> {resultadoTeste.message}
        </div>
      )}

      {form.lastError && (
        <div className={`${classes.estado} ${classes.erro}`}>
          <strong>Última tentativa falhou:</strong> {form.lastError}
        </div>
      )}
    </>
  );

  const renderLogs = () => (
    <>
      <div className={classes.barra}>
        <TextField
          select
          size="small"
          variant="outlined"
          label="Situação"
          value={filtroLog}
          onChange={(e) => {
            setFiltroLog(e.target.value);
            setPaginaLog(1);
          }}
          style={{ minWidth: 160 }}
        >
          <MenuItem value="todos">Todos</MenuItem>
          <MenuItem value="enviado">Enviados</MenuItem>
          <MenuItem value="falhou">Falharam</MenuItem>
        </TextField>
        <Typography className={classes.ajuda} style={{ margin: 0 }}>
          {totalLogs} registro(s)
        </Typography>
      </div>

      {logs.length === 0 ? (
        <Typography className={classes.ajuda}>
          Nenhum evento registrado ainda. O registro começa a partir de agora: cada
          venda, agendamento e disparo de automação enviado à Meta aparece aqui, com
          o motivo quando falha.
        </Typography>
      ) : (
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Quando</TableCell>
              <TableCell>Evento</TableCell>
              <TableCell>Origem</TableCell>
              <TableCell>Contato</TableCell>
              <TableCell>Pixel</TableCell>
              <TableCell>Resultado</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {logs.map((l) => (
              <TableRow key={l.id}>
                <TableCell>{formatDate(l.createdAt)}</TableCell>
                <TableCell>
                  {l.eventName}
                  {l.value ? ` · R$ ${Number(l.value).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : ""}
                </TableCell>
                <TableCell>{ORIGENS[l.origin] || l.origin}</TableCell>
                <TableCell>{l.contactName || l.contactNumber || (l.ticketId ? `#${l.ticketId}` : "—")}</TableCell>
                <TableCell>{l.configName || l.datasetId || "—"}</TableCell>
                <TableCell>
                  <span
                    className={classes.chip}
                    style={{
                      color: l.status === "enviado" ? "#2E7D4A" : "#B53030",
                      backgroundColor: l.status === "enviado" ? "rgba(63,164,91,0.14)" : "rgba(209,67,67,0.14)",
                    }}
                  >
                    {l.status === "enviado" ? "Enviado" : "Falhou"}
                  </span>
                  {l.error && <div className={classes.celulaErro}>{l.error}</div>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {temMaisLogs && (
        <Button size="small" style={{ marginTop: 8 }} onClick={() => setPaginaLog((p) => p + 1)}>
          Carregar mais
        </Button>
      )}
    </>
  );

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>Conversões Meta</DialogTitle>
      <DialogContent>
        {!form && (
          <Tabs
            value={aba}
            onChange={(_, v) => setAba(v)}
            indicatorColor="primary"
            textColor="primary"
            className={classes.abas}
          >
            <Tab label="Pixels" />
            <Tab label="Logs de eventos" />
          </Tabs>
        )}
        {form ? renderForm() : aba === 0 ? renderLista() : renderLogs()}
      </DialogContent>
      <DialogActions>
        {form ? (
          <>
            <Button onClick={() => setForm(null)} color="secondary">
              Voltar
            </Button>
            <Button
              onClick={handleTestar}
              color="primary"
              variant="outlined"
              disabled={ocupado || !form.datasetId.trim()}
            >
              Testar
            </Button>
            <Button
              onClick={handleSalvar}
              color="primary"
              variant="contained"
              disabled={ocupado || !form.datasetId.trim()}
            >
              Salvar
            </Button>
          </>
        ) : (
          <Button onClick={onClose} color="secondary">
            Fechar
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default MetaConversionConfigModal;
