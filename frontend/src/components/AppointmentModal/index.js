import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import moment from "moment";

import Button from "@material-ui/core/Button";
import CircularProgress from "@material-ui/core/CircularProgress";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  linha: {
    display: "flex",
    gap: theme.spacing(2),
    marginTop: theme.spacing(2),
  },
  metade: {
    flex: 1,
  },
  aviso: {
    fontSize: 12,
    color: theme.palette.tintaSuave,
    marginTop: theme.spacing(2),
  },
}));

/**
 * O instante LOCAL da agenda, do jeito que o `datetime-local` espera.
 *
 * Os 16 primeiros caracteres do que o Google devolve (`2026-08-21T14:30:00-03:00`)
 * já são a hora de parede do compromisso — o Google entrega o `dateTime` no
 * fuso do próprio evento. Passar isso por `moment()` converteria para o fuso do
 * NAVEGADOR: quem abrisse de São Paulo um compromisso de uma loja de Cuiabá
 * veria 15:30 no lugar de 14:30 e, ao salvar, MOVERIA o compromisso uma hora —
 * sem erro nenhum na tela.
 */
const paraCampoLocal = (iso) => String(iso || "").slice(0, 16);

const proximaHoraCheia = () => moment().add(1, "hour").startOf("hour");

const estadoInicial = () => {
  const inicio = proximaHoraCheia();
  return {
    titulo: "",
    inicio: inicio.format("YYYY-MM-DDTHH:mm"),
    fim: inicio.clone().add(1, "hour").format("YYYY-MM-DDTHH:mm"),
    local: "",
    descricao: "",
  };
};

/**
 * Marca (ou corrige) um compromisso na agenda do Google conectada.
 *
 * Não existe cópia no banco do CRM de propósito: a agenda é a fonte da verdade
 * — o agente de IA também escreve nela — e uma segunda cópia aqui envelheceria
 * em silêncio no dia em que alguém editasse o compromisso pelo celular.
 */
const AppointmentModal = ({ open, onClose, evento, aoSalvar }) => {
  const classes = useStyles();

  const [dados, setDados] = useState(estadoInicial);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState(null);

  const editando = Boolean(evento?.id);

  useEffect(() => {
    if (!open) return;

    setErro(null);

    if (evento?.id) {
      setDados({
        titulo: evento.title === "(sem título)" ? "" : evento.title || "",
        inicio: paraCampoLocal(evento.start),
        fim: paraCampoLocal(evento.end),
        local: evento.location || "",
        descricao: evento.descricao || "",
      });
      return;
    }

    setDados(estadoInicial());
    // O compromisso reaberto não pode herdar o anterior: a cada abertura o
    // formulário nasce limpo, como o modal de motivo de finalização.
  }, [open, evento]);

  /**
   * Mexer no início ARRASTA o término, preservando a duração.
   *
   * É o que a própria agenda do Google faz. Sem isso, adiar um compromisso em
   * duas horas produz um término no passado do início e o salvar volta com
   * erro, obrigando a corrigir dois campos para mudar uma coisa só.
   */
  const handleInicio = (valor) => {
    setDados((atual) => {
      const antes = moment(atual.inicio);
      const depois = moment(valor);
      const fim = moment(atual.fim);

      if (!depois.isValid() || !antes.isValid() || !fim.isValid()) {
        return { ...atual, inicio: valor };
      }

      const duracao = fim.diff(antes);
      return {
        ...atual,
        inicio: valor,
        fim:
          duracao > 0
            ? depois.clone().add(duracao, "ms").format("YYYY-MM-DDTHH:mm")
            : atual.fim,
      };
    });
  };

  const handleCampo = (campo) => (e) =>
    setDados((atual) => ({ ...atual, [campo]: e.target.value }));

  const handleSalvar = async () => {
    setErro(null);

    if (!dados.titulo.trim()) {
      setErro("Dê um título ao compromisso.");
      return;
    }
    if (!dados.inicio || !dados.fim) {
      setErro("Informe o início e o término.");
      return;
    }
    if (dados.fim <= dados.inicio) {
      setErro("O término precisa ser depois do início.");
      return;
    }

    setSalvando(true);
    try {
      const corpo = {
        titulo: dados.titulo,
        inicio: dados.inicio,
        fim: dados.fim,
        local: dados.local,
        descricao: dados.descricao,
      };

      const { data } = editando
        ? await api.put(
            `/google-calendar/events/${encodeURIComponent(evento.id)}`,
            corpo
          )
        : await api.post("/google-calendar/events", corpo);

      toast.success(
        editando ? "Compromisso atualizado na agenda." : "Compromisso marcado na agenda."
      );
      if (aoSalvar) aoSalvar(data?.event || null);
      onClose();
    } catch (err) {
      // O motivo fica NA TELA, não só num toast de 2s: ele muda o que a pessoa
      // vai fazer em seguida (reconectar a agenda, trocar o horário), e não dá
      // para contar que ela estivesse olhando naquele instante.
      setErro(
        err?.response?.data?.error ||
          err?.response?.data?.message ||
          "Não foi possível salvar o compromisso."
      );
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        {editando ? "Editar compromisso" : "Novo compromisso"}
      </DialogTitle>
      <DialogContent dividers>
        <TextField
          label="Título"
          value={dados.titulo}
          onChange={handleCampo("titulo")}
          variant="outlined"
          size="small"
          fullWidth
          autoFocus
          placeholder="Diagnóstico — nome do cliente"
        />

        <div className={classes.linha}>
          <TextField
            className={classes.metade}
            label="Início"
            type="datetime-local"
            value={dados.inicio}
            onChange={(e) => handleInicio(e.target.value)}
            variant="outlined"
            size="small"
            InputLabelProps={{ shrink: true }}
          />
          <TextField
            className={classes.metade}
            label="Término"
            type="datetime-local"
            value={dados.fim}
            onChange={handleCampo("fim")}
            variant="outlined"
            size="small"
            InputLabelProps={{ shrink: true }}
          />
        </div>

        <div className={classes.linha}>
          <TextField
            className={classes.metade}
            label="Local (opcional)"
            value={dados.local}
            onChange={handleCampo("local")}
            variant="outlined"
            size="small"
          />
        </div>

        <div className={classes.linha}>
          <TextField
            className={classes.metade}
            label="Descrição (opcional)"
            value={dados.descricao}
            onChange={handleCampo("descricao")}
            variant="outlined"
            size="small"
            multiline
            minRows={3}
          />
        </div>

        <Typography className={classes.aviso}>
          O horário é o da agenda da empresa, e quem marcou fica registrado na
          descrição do compromisso.
        </Typography>

        {evento?.recorrente && (
          <Typography className={classes.aviso}>
            Este compromisso se repete: a alteração vale só para este dia.
          </Typography>
        )}

        {erro && (
          <Typography
            role="alert"
            className={classes.aviso}
            style={{ color: "#C0392B", fontWeight: 600 }}
          >
            {erro}
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary" disabled={salvando}>
          Cancelar
        </Button>
        <Button
          onClick={handleSalvar}
          color="primary"
          variant="contained"
          disabled={salvando}
        >
          {editando ? "Salvar" : "Marcar na agenda"}
          {salvando && (
            <CircularProgress size={16} style={{ marginLeft: 8 }} />
          )}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default AppointmentModal;
