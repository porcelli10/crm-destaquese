import React, { useEffect, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Grid from "@material-ui/core/Grid";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import Switch from "@material-ui/core/Switch";
import { makeStyles } from "@material-ui/core/styles";
import FileCopyOutlinedIcon from "@material-ui/icons/FileCopyOutlined";
import { toast } from "react-toastify";
import QRCode from "react-qr-code";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import copiarTexto from "../../helpers/copiarTexto";
import { haQuanto } from "../../helpers/mapa";
import ConfirmationModal from "../ConfirmationModal";

const useStyles = makeStyles((theme) => ({
  motoboy: {
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 10,
    padding: theme.spacing(1.25, 1.5),
    marginBottom: theme.spacing(1),
  },
  topo: { display: "flex", alignItems: "center", gap: 8 },
  nome: { fontWeight: 700, flex: 1 },
  campo: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    fontSize: 12.5,
    fontFamily: "monospace",
    wordBreak: "break-all",
  },
  rotulo: { fontFamily: "inherit", fontSize: 12, opacity: 0.7, minWidth: 130 },
  passos: { fontSize: 13, lineHeight: 1.6, paddingLeft: 18, margin: theme.spacing(0.5, 0, 1.5) },
  qr: { display: "flex", flexDirection: "column", alignItems: "center", margin: theme.spacing(1, 0) },
  // QR sempre em fundo branco: no modo escuro o leitor não acha o código.
  qrFundo: { background: "#FFFFFF", padding: 10, borderRadius: 8, lineHeight: 0 },
}));

/**
 * Conteúdo do QR que o Traccar Client lê no botão de QR das configurações:
 * um link http(s) vira o Server URL (origem + caminho) e os parâmetros entram
 * na configuração. Conferido no código do app (configuration_service.dart).
 * Frequência de 10 s; a de fábrica é 300 (um ponto a cada 5 minutos).
 *
 * Parado por 60 s o app PAUSA o GPS (stop_detection, ligado de fábrica) e só
 * volta ao se mexer ou andar 100 m. Decisão do Fabio (16/11): mandar SEMPRE,
 * `stop_detection=false` — ponto a cada 10 s mesmo parado, com o custo de
 * bateria; o motoboy liga o serviço no expediente e desliga ao terminar.
 * Com a pausa desligada o app não usa o heartbeat (só vale com a pausa).
 */
const linkDoApp = (serverUrl, token) => {
  const p = new URLSearchParams({
    id: token,
    accuracy: "high",
    interval: "10",
    distance: "0",
    angle: "0",
    buffer: "true",
    stop_detection: "false",
    wakelock: "true",
  });
  return `${serverUrl}?${p.toString()}`;
};

const copiar = async (t) => {
  const ok = await copiarTexto(t);
  ok ? toast.success("Copiado.") : toast.error("Não consegui copiar; selecione e copie à mão.");
};

/**
 * Motoboys da loja e como configurar o app de rastreio no celular de cada
 * um. Admin: o identificador do app é a "senha" da posição dele.
 */
const CouriersModal = ({ open, onClose }) => {
  const classes = useStyles();
  const [lista, setLista] = useState([]);
  const [serverUrl, setServerUrl] = useState(null);
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [trocar, setTrocar] = useState(null);
  const [aberto, setAberto] = useState(null);

  const carregar = async () => {
    try {
      const [{ data: motoboys }, { data: setup }] = await Promise.all([
        api.get("/deliveries/couriers"),
        api.get("/deliveries/setup"),
      ]);
      setLista(motoboys);
      setServerUrl(setup.serverUrl);
    } catch (err) {
      toastError(err);
    }
  };

  useEffect(() => {
    if (!open) return undefined;
    carregar();
    // Quem está configurando o celular olha para esta tela esperando o
    // "app conectado": ela se atualiza sozinha a cada 10 s enquanto aberta.
    const relogio = setInterval(() => {
      api
        .get("/deliveries/couriers")
        .then(({ data }) => setLista(data))
        .catch(() => {});
    }, 10000);
    return () => clearInterval(relogio);
  }, [open]);

  const adicionar = async () => {
    try {
      await api.post("/deliveries/couriers", { name: nome, phone: telefone });
      setNome("");
      setTelefone("");
      carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const alternar = async (m) => {
    try {
      await api.put(`/deliveries/couriers/${m.id}`, { name: m.name, phone: m.phone, active: !m.active });
      carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const trocarToken = async (m) => {
    try {
      await api.post(`/deliveries/couriers/${m.id}/token`);
      toast.success("Identificador trocado. Atualize no app do celular dele.");
      carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const linha = (rotulo, valor) => (
    <div className={classes.campo}>
      <span className={classes.rotulo}>{rotulo}</span>
      <span style={{ flex: 1 }}>{valor || "—"}</span>
      {valor && (
        <Tooltip title="Copiar">
          <IconButton size="small" aria-label={`Copiar ${rotulo}`} onClick={() => copiar(valor)}>
            <FileCopyOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </div>
  );

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>Motoboys</DialogTitle>
      <DialogContent dividers>
        <strong style={{ fontSize: 13 }}>Como configurar o celular do motoboy (uma vez só)</strong>
        <ol className={classes.passos}>
          <li>No celular do motoboy, instalar o app gratuito <b>Traccar Client</b> (Play Store ou App Store).</li>
          <li>
            No app, tocar no ícone de <b>QR code</b> no alto da tela e apontar para o <b>QR do motoboy</b>, aqui
            embaixo. Endereço, identificador e frequência entram sozinhos.
          </li>
          <li>Permitir a localização <b>"Sempre"</b> e ligar o serviço no app (<b>Service status</b>).</li>
        </ol>
        <div style={{ fontSize: 12.5, opacity: 0.8, marginBottom: 8 }}>
          Com o serviço ligado o app manda a posição a cada 10 segundos, mesmo parado, e isso gasta bateria:
          o motoboy liga ao começar o expediente e desliga ao terminar.
        </div>
        <div style={{ fontSize: 12.5, opacity: 0.8, marginBottom: 8 }}>
          Em até um minuto o motoboy passa a mostrar <b>"app conectado agora"</b>. O app pode ficar ligado o dia
          todo: o CRM só guarda onde ele está durante uma entrega em andamento.
        </div>

        <Grid container spacing={1} alignItems="center" style={{ margin: "12px 0" }}>
          <Grid item xs={12} sm={5}>
            <TextField label="Nome" value={nome} onChange={(e) => setNome(e.target.value)} variant="outlined" margin="dense" fullWidth size="small" />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField label="Telefone" value={telefone} onChange={(e) => setTelefone(e.target.value)} variant="outlined" margin="dense" fullWidth size="small" />
          </Grid>
          <Grid item xs={12} sm={3}>
            <Button fullWidth variant="contained" color="primary" onClick={adicionar} disabled={!nome.trim()}>
              Adicionar
            </Button>
          </Grid>
        </Grid>

        {lista.map((m) => (
          <div key={m.id} className={classes.motoboy} style={{ opacity: m.active ? 1 : 0.55 }}>
            <div className={classes.topo}>
              <span className={classes.nome}>{m.name}</span>
              <span style={{ fontSize: 12, opacity: 0.75 }}>
                {m.lastSeenAt || m.lastAt
                  ? `app conectado ${haQuanto(m.lastSeenAt || m.lastAt)}`
                  : "o app ainda não se conectou"}
                {m.lastBattery !== null && m.lastBattery !== undefined ? ` · bateria ${m.lastBattery}%` : ""}
              </span>
              <Tooltip title={m.active ? "Desativar" : "Reativar"}>
                <Switch size="small" color="primary" checked={m.active} onChange={() => alternar(m)} />
              </Tooltip>
            </div>
            {aberto === m.id && serverUrl && (
              <div className={classes.qr}>
                <div className={classes.qrFundo}>
                  <QRCode value={linkDoApp(serverUrl, m.trackerToken)} size={176} />
                </div>
                <div style={{ fontSize: 12.5, marginTop: 8, textAlign: "center" }}>
                  Depois de escanear, confira se o serviço do app está <b>ligado</b>. Esta tela se atualiza
                  sozinha: o motoboy passa a mostrar "app conectado agora".
                </div>
                <details style={{ fontSize: 12.5, marginTop: 8, alignSelf: "stretch" }}>
                  <summary style={{ cursor: "pointer" }}>Configurar à mão (sem QR)</summary>
                  {linha("Server URL", serverUrl)}
                  {linha("Device identifier", m.trackerToken)}
                  <div style={{ opacity: 0.75, marginTop: 4 }}>
                    E também: Location accuracy <b>High</b>, Frequency <b>10</b>, Distance <b>0</b>.
                  </div>
                </details>
              </div>
            )}
            <Button size="small" color="primary" onClick={() => setAberto(aberto === m.id ? null : m.id)}>
              {aberto === m.id ? "Esconder QR" : "Mostrar QR para o app"}
            </Button>
            <Button size="small" onClick={() => setTrocar(m)}>Trocar identificador</Button>
          </div>
        ))}
        {!lista.length && <div style={{ opacity: 0.7, fontSize: 13 }}>Nenhum motoboy cadastrado.</div>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Fechar</Button>
      </DialogActions>

      <ConfirmationModal
        title="Trocar o identificador?"
        open={Boolean(trocar)}
        onClose={() => setTrocar(null)}
        onConfirm={() => trocarToken(trocar)}
      >
        O identificador atual para de valer na hora. Use quando o celular for perdido ou trocado, e cole o novo no app.
      </ConfirmationModal>
    </Dialog>
  );
};

export default CouriersModal;
