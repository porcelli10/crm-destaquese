import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";

import Autocomplete from "@material-ui/lab/Autocomplete";
import Box from "@material-ui/core/Box";
import Button from "@material-ui/core/Button";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import Grid from "@material-ui/core/Grid";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ButtonWithSpinner from "../ButtonWithSpinner";

const useStyles = makeStyles((theme) => ({
  legenda: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(1),
  },
  aviso: {
    background: "#FFF4E5",
    color: "#1A1A1A",
    border: "1px solid #FFD9A0",
    borderRadius: 6,
    padding: theme.spacing(1.5),
    fontSize: "0.8125rem",
    lineHeight: 1.6,
    marginTop: theme.spacing(1),
  },
}));

/** Hoje no fuso da LOJA (UTC-3), nunca `new Date()` cru no container em UTC. */
const hojeISO = () => {
  const agora = new Date(Date.now() - 3 * 60 * 60 * 1000);
  return agora.toISOString().slice(0, 10);
};

const VAZIO = {
  nome: "",
  telefone: "",
  email: "",
  valor: "",
  vencimento: hojeISO(),
  descricao: "",
};

/**
 * Registra uma conta a receber JÁ COM o cliente.
 *
 * ## Um formulário só, e não "cadastre o contato antes"
 *
 * O caminho anterior exigia que o cliente já existisse no CRM com o e-mail
 * preenchido — e medido em 2026-08-31: **0 dos 136 lançamentos tinham cliente
 * vinculado** e só **9 dos 95.987 contatos têm e-mail**. Mandar a pessoa
 * cadastrar o contato noutra tela, voltar e então lançar é o atrito que faz a
 * cobrança nunca chegar ao Caixa.
 *
 * Cliente existente é escolhido na busca; cliente novo é digitado aqui mesmo.
 */
const NovaCobrancaModal = ({ open, onClose, onCriada }) => {
  const classes = useStyles();

  const [dados, setDados] = useState(VAZIO);
  const [contato, setContato] = useState(null);
  const [busca, setBusca] = useState("");
  const [contatos, setContatos] = useState([]);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!open) {
      // Zera ao fechar: reaproveitar o valor anterior carimbaria a cobrança
      // seguinte com os dados da passada.
      setDados(VAZIO);
      setContato(null);
      setBusca("");
      setContatos([]);
    }
  }, [open]);

  useEffect(() => {
    if (!open || busca.length < 3) {
      setContatos([]);
      return undefined;
    }

    // Mesma régua e mesmo atraso do NewTicketModal: três letras e meio segundo.
    const t = setTimeout(async () => {
      try {
        const { data } = await api.get("contacts", {
          params: { searchParam: busca },
        });
        setContatos(data.contacts || []);
      } catch (err) {
        toastError(err);
      }
    }, 500);

    return () => clearTimeout(t);
  }, [busca, open]);

  /*
   * Escolher um cliente PREENCHE os campos com o que ele já tem.
   *
   * É o que torna a sobrescrita honesta: o e-mail atual fica à vista, então
   * mudá-lo é uma edição deliberada e não um efeito colateral de lançar uma
   * cobrança. O servidor grava o e-mail digitado — sem isto, ele o descartaria
   * em silêncio, porque `CreateOrUpdateContactService` só grava e-mail ao criar.
   */
  const escolherContato = (c) => {
    setContato(c);

    if (c) {
      setDados((atual) => ({
        ...atual,
        nome: c.name || "",
        telefone: c.number || "",
        email: c.email || "",
      }));
    }
  };

  const mudar = (campo) => (e) =>
    setDados((atual) => ({ ...atual, [campo]: e.target.value }));

  const podeSalvar =
    !salvando &&
    Boolean(String(dados.valor).trim()) &&
    Boolean(dados.vencimento) &&
    (contato || String(dados.telefone).replace(/\D/g, "").length >= 10);

  const salvar = async () => {
    setSalvando(true);

    try {
      const { data } = await api.post("/finance/charges", {
        contactId: contato?.id || undefined,
        nome: dados.nome,
        telefone: dados.telefone,
        email: dados.email,
        valor: dados.valor,
        vencimento: dados.vencimento,
        descricao: dados.descricao,
      });

      toast.success("Cobrança registrada.");
      if (onCriada) onCriada(data);
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>Nova cobrança</DialogTitle>

      <DialogContent dividers>
        <Typography className={classes.legenda}>
          Procure um cliente que já existe, ou digite os dados de um novo. O
          telefone e o e-mail são o que decide por onde a cobrança pode sair.
        </Typography>

        <Autocomplete
          options={contatos}
          getOptionLabel={(o) =>
            `${o.name || ""}${o.number ? ` — ${o.number}` : ""}`
          }
          value={contato}
          onChange={(_, v) => escolherContato(v)}
          onInputChange={(_, v) => setBusca(v)}
          noOptionsText={
            busca.length < 3
              ? "Digite ao menos 3 letras"
              : "Nenhum cliente encontrado — preencha abaixo para cadastrar"
          }
          renderInput={(params) => (
            <TextField
              {...params}
              label="Cliente já cadastrado"
              variant="outlined"
              size="small"
              margin="dense"
              fullWidth
            />
          )}
        />

        <Box mt={2}>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                variant="outlined"
                size="small"
                label="Nome do cliente"
                value={dados.nome}
                onChange={mudar("nome")}
              />
            </Grid>

            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                variant="outlined"
                size="small"
                label="Telefone (com DDD)"
                placeholder="11 98765-4321"
                value={dados.telefone}
                onChange={mudar("telefone")}
                disabled={Boolean(contato)}
                helperText={
                  contato
                    ? "Do cliente escolhido"
                    : "O DDI 55 é acrescentado sozinho"
                }
              />
            </Grid>

            <Grid item xs={12}>
              <TextField
                fullWidth
                variant="outlined"
                size="small"
                label="E-mail do cliente"
                placeholder="cliente@exemplo.com.br"
                value={dados.email}
                onChange={mudar("email")}
                helperText="Sem e-mail, a cobrança só sai por WhatsApp e SMS."
              />
            </Grid>

            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                variant="outlined"
                size="small"
                label="Valor (R$)"
                placeholder="120,00"
                value={dados.valor}
                onChange={mudar("valor")}
              />
            </Grid>

            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                type="date"
                variant="outlined"
                size="small"
                label="Vencimento"
                InputLabelProps={{ shrink: true }}
                value={dados.vencimento}
                onChange={mudar("vencimento")}
              />
            </Grid>

            <Grid item xs={12}>
              <TextField
                fullWidth
                variant="outlined"
                size="small"
                label="Descrição"
                placeholder="Troca de tela — OS 128"
                value={dados.descricao}
                onChange={mudar("descricao")}
              />
            </Grid>
          </Grid>

          {contato && dados.email && dados.email !== (contato.email || "") && (
            <div className={classes.aviso}>
              O e-mail de <strong>{contato.name}</strong> vai ser atualizado
              para <strong>{dados.email}</strong> no cadastro do cliente.
            </div>
          )}
        </Box>
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose} color="secondary" disabled={salvando}>
          Cancelar
        </Button>
        <ButtonWithSpinner
          variant="contained"
          color="primary"
          loading={salvando}
          disabled={!podeSalvar}
          onClick={salvar}
        >
          Registrar
        </ButtonWithSpinner>
      </DialogActions>
    </Dialog>
  );
};

export default NovaCobrancaModal;
