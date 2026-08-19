import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import Divider from "@material-ui/core/Divider";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import IconButton from "@material-ui/core/IconButton";
import Switch from "@material-ui/core/Switch";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import CheckOutlinedIcon from "@material-ui/icons/CheckOutlined";
import CloseOutlinedIcon from "@material-ui/icons/CloseOutlined";
import EditOutlinedIcon from "@material-ui/icons/EditOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ButtonWithSpinner from "../ButtonWithSpinner";

const CHAVE_DA_EXIGENCIA = "closeReasonRequired";

const useStyles = makeStyles((theme) => ({
  raiz: {
    width: "100%",
  },
  legenda: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(2),
  },
  aviso: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginTop: theme.spacing(0.5),
    marginBottom: theme.spacing(2),
  },
  linhaDeCadastro: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "flex-start",
    marginBottom: theme.spacing(2),
  },
  divisor: {
    marginTop: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  inativa: {
    opacity: 0.55,
  },
  vazio: {
    padding: theme.spacing(3),
    textAlign: "center",
    fontSize: "0.875rem",
    color: theme.palette.tintaSuave,
  },
}));

/**
 * A lista de motivos de finalização da empresa, e o interruptor que a torna
 * obrigatória.
 *
 * As duas coisas moram na mesma tela de propósito: a exigência não faz sentido
 * sem a lista, e uma lista que ninguém é obrigado a usar volta vazia no
 * relatório. Separá-las faria o admin ligar o interruptor num lugar e descobrir
 * noutro que ele não tinha efeito.
 */
const CloseReasonsManager = () => {
  const classes = useStyles();

  const [reasons, setReasons] = useState([]);
  const [exigir, setExigir] = useState(true);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [novo, setNovo] = useState("");
  const [emEdicao, setEmEdicao] = useState(null);
  const [nomeEditado, setNomeEditado] = useState("");

  const carregar = async () => {
    setCarregando(true);
    try {
      const [lista, settings] = await Promise.all([
        api.get("/ticket-close-reasons", { params: { all: true } }),
        api.get("/settings"),
      ]);
      setReasons(lista.data.reasons || []);

      // Ausente = ligado. Exigir nasce ligado, e o interruptor desliga — motivo
      // opcional na prática vira motivo vazio.
      const setting = (settings.data || []).find(
        (s) => s.key === CHAVE_DA_EXIGENCIA
      );
      setExigir(setting?.value !== "disabled");
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleExigir = async (marcado) => {
    setExigir(marcado);
    try {
      await api.put(`/settings/${CHAVE_DA_EXIGENCIA}`, {
        value: marcado ? "enabled" : "disabled",
      });
    } catch (err) {
      // Volta ao valor anterior: interruptor que fica ligado na tela e
      // desligado no banco é pior do que interruptor que não mexe.
      setExigir(!marcado);
      toastError(err);
    }
  };

  const handleAdicionar = async () => {
    const nome = novo.trim();
    if (!nome) return;

    setSalvando(true);
    try {
      await api.post("/ticket-close-reasons", { name: nome });
      setNovo("");
      await carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const handleSugestoes = async () => {
    setSalvando(true);
    try {
      const { data } = await api.post("/ticket-close-reasons/seed");
      // Diz o que aconteceu de verdade: "pronto!" depois de não criar nada,
      // porque a lista já tinha tudo, deixaria o admin procurando o que mudou.
      toast.success(
        data.criados.length
          ? `${data.criados.length} motivo(s) criado(s).` +
              (data.pulados.length
                ? ` ${data.pulados.length} já existiam e foram mantidos.`
                : "")
          : "Todos os motivos sugeridos já estavam cadastrados."
      );
      await carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const handleAtivo = async (reason, ativo) => {
    try {
      await api.put(`/ticket-close-reasons/${reason.id}`, { active: ativo });
      await carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const handleRenomear = async (reason) => {
    const nome = nomeEditado.trim();
    if (!nome || nome === reason.name) {
      setEmEdicao(null);
      return;
    }

    try {
      await api.put(`/ticket-close-reasons/${reason.id}`, { name: nome });
      setEmEdicao(null);
      await carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const ativos = reasons.filter((reason) => reason.active);
