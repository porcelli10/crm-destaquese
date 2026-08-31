import React, { useEffect, useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  Typography,
} from "@material-ui/core";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import mensagemDoErro from "../../errors/mensagemDoErro";

/**
 * Enviar uma localização para o cliente.
 *
 * O CRM nunca enviou o tipo `location`: as 523 localizações "enviadas" medidas
 * em produção são eco do celular (436) ou um link do Maps colado no campo de
 * texto. A diferença para o cliente é grande — o link chega como link, e a
 * localização chega como o card navegável do WhatsApp.
 *
 * ## Aceita o LINK, porque ninguém sabe a latitude de cor
 *
 * O que a pessoa tem em mãos é o endereço copiado do Google Maps. Quem entende
 * os formatos é `helpers/localizacaoParaEnvio`, **no servidor** — régua que
 * mora só no navegador não é régua, e aqui o erro custa uma mensagem enviada
 * para o cliente, que não tem desfazer.
 *
 * Link encurtado (`maps.app.goo.gl`) é recusado com o motivo na tela: resolvê-lo
 * exigiria a API de Geocoding do Google — chave, cobrança, e o endereço do
 * cliente saindo do painel para um terceiro.
 *
 * ## O motivo do erro fica NA TELA, não num toast
 *
 * Ele muda o que a pessoa faz em seguida (abrir o link no navegador e copiar as
 * coordenadas), e não dá para depender de ela estar olhando dois segundos.
 * Mesma decisão do aviso de falha de envio no campo de mensagem.
 */

const useStyles = makeStyles((theme) => ({
  campo: {
    marginBottom: theme.spacing(2),
  },
  aviso: {
    color: theme.palette.error.main,
    fontSize: 13,
    marginBottom: theme.spacing(1),
    whiteSpace: "pre-wrap",
  },
  ajuda: {
    color: theme.palette.tintaSuave,
    fontSize: 12,
    marginBottom: theme.spacing(2),
  },
}));

const LocationModal = ({ open, onClose, ticketId }) => {
  const classes = useStyles();

  const [localizacao, setLocalizacao] = useState("");
  const [nome, setNome] = useState("");
  const [endereco, setEndereco] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState(null);

  // Zera a cada abertura: reaproveitar o que ficou mandaria a localização do
  // atendimento anterior para o cliente deste.
  useEffect(() => {
    if (open) {
      setLocalizacao("");
      setNome("");
      setEndereco("");
      setErro(null);
      setEnviando(false);
    }
  }, [open]);

  const enviar = async () => {
    setEnviando(true);
    setErro(null);
    try {
      await api.post(`/messages/${ticketId}/location`, {
        localizacao,
        nome,
        endereco,
      });
      onClose();
    } catch (err) {
      // O modal NÃO fecha na falha: fechando, o atendente veria a tela mudar e
      // acreditaria ter enviado uma localização que nunca saiu.
      setErro(mensagemDoErro(err));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Enviar localização</DialogTitle>

      <DialogContent dividers>
        {erro && <div className={classes.aviso}>{erro}</div>}

        <TextField
          className={classes.campo}
          label="Link do Google Maps ou coordenadas"
          placeholder="https://maps.google.com/maps?q=-3.063,-59.933"
          variant="outlined"
          fullWidth
          autoFocus
          value={localizacao}
          onChange={(e) => setLocalizacao(e.target.value)}
        />

        <Typography className={classes.ajuda}>
          Abra o local no Google Maps e copie o endereço da barra do navegador.
          Link encurtado (maps.app.goo.gl) precisa ser aberto antes, para as
          coordenadas aparecerem.
        </Typography>

        <TextField
          className={classes.campo}
          label="Nome do local (opcional)"
          placeholder="Ex.: IBTECH Assistência"
          variant="outlined"
          fullWidth
          value={nome}
          onChange={(e) => setNome(e.target.value)}
        />

        <TextField
          label="Endereço (opcional)"
          placeholder="Ex.: Av. Constantino Nery, 100 - Manaus/AM"
          variant="outlined"
          fullWidth
          value={endereco}
          onChange={(e) => setEndereco(e.target.value)}
        />
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose} disabled={enviando} color="secondary">
          Cancelar
        </Button>
        <Button
          onClick={enviar}
          disabled={enviando || !localizacao.trim()}
          variant="contained"
          color="primary"
        >
          {enviando ? "Enviando…" : "Enviar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default LocationModal;
