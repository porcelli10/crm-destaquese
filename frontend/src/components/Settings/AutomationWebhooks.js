import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import FormHelperText from "@material-ui/core/FormHelperText";
import Grid from "@material-ui/core/Grid";
import IconButton from "@material-ui/core/IconButton";
import MenuItem from "@material-ui/core/MenuItem";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import AddOutlinedIcon from "@material-ui/icons/AddOutlined";
import DeleteOutlineOutlinedIcon from "@material-ui/icons/DeleteOutlineOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ButtonWithSpinner from "../ButtonWithSpinner";
import { MAXIMO_DE_WEBHOOKS } from "../../helpers/webhooksDeAutomacao";

const TODAS = "";

const useStyles = makeStyles((theme) => ({
  raiz: {
    width: "100%",
    textAlign: "left",
  },
  legenda: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(2),
  },
  linha: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "flex-start",
    marginBottom: theme.spacing(1),
  },
  conexao: {
    minWidth: 200,
  },
  url: {
    flex: 1,
  },
  acoes: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "center",
    marginTop: theme.spacing(1),
  },
  vazio: {
    fontSize: "0.8125rem",
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(1),
  },
}));

/**
 * Os destinos do webhook de automação (IA) — um por linha, cada um podendo
 * valer para UMA conexão ou para todas.
 *
 * Era um campo de texto único por empresa. Não expressava o cliente com duas
 * conexões e dois agentes: os eventos que pausam e retomam a IA saíam de um
 * endereço só, então ou um dos agentes nunca era pausado, ou os dois recebiam
 * tudo e o agente errado pausava um contato que não é dele.
 *
 * A lista é gravada INTEIRA de uma vez (`PUT /automation-webhooks`), e não
 * linha a linha: a tela sabe dizer o estado final, e é só isso que ela sabe
 * dizer. Salvar linha a linha exigiria tratar "sumiu da lista" como remoção —
 * o mesmo trabalho, com mais formas de errar.
 */
const AutomationWebhooks = () => {
  const classes = useStyles();

  const [linhas, setLinhas] = useState([]);
  const [conexoes, setConexoes] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    let vivo = true;

    const carregar = async () => {
      try {
        const [webhooks, whats] = await Promise.all([
          api.get("/automation-webhooks"),
          api.get("/whatsapp"),
        ]);
        if (!vivo) return;

        setLinhas(
          (webhooks.data || []).map((w) => ({
            url: w.url || "",
            whatsappId: w.whatsappId ? String(w.whatsappId) : TODAS,
          }))
        );
        setConexoes(whats.data || []);
      } catch (err) {
        if (vivo) toastError(err);
      } finally {
        if (vivo) setCarregando(false);
      }
    };

    carregar();
    return () => {
      vivo = false;
    };
  }, []);

  const mexer = (i, mudanca) =>
    setLinhas((atual) =>
      atual.map((linha, j) => (i === j ? { ...linha, ...mudanca } : linha))
    );

  const acrescentar = () =>
    setLinhas((atual) => [...atual, { url: "", whatsappId: TODAS }]);

  const remover = (i) =>
    setLinhas((atual) => atual.filter((_, j) => j !== i));

  const salvar = async () => {
    setSalvando(true);
    try {
      const { data } = await api.put("/automation-webhooks", {
        // Linha em branco não vai: acrescentar e desistir é o caso mais comum,
        // e recusar o salvamento inteiro por causa dela seria implicância.
        webhooks: linhas
          .filter((l) => l.url.trim())
          .map((l) => ({
            url: l.url.trim(),
            whatsappId: l.whatsappId === TODAS ? null : Number(l.whatsappId),
          })),
      });

      setLinhas(
        (data || []).map((w) => ({
          url: w.url || "",
          whatsappId: w.whatsappId ? String(w.whatsappId) : TODAS,
        }))
      );
      toast.success("Webhooks salvos.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const cheio = linhas.length >= MAXIMO_DE_WEBHOOKS;

  return (
    <div className={classes.raiz}>
      <Typography className={classes.legenda}>
        POST (best-effort) com as mensagens recebidas (message.received) e os
        eventos do CRM — ticket aceito, transferido, devolvido e finalizado —,
        que é o que pausa e retoma o agente de IA. Ex.: agente de IA / n8n.
      </Typography>

      {!carregando && !linhas.length && (
        <Typography className={classes.vazio}>
          Nenhum webhook configurado. Sem pelo menos um, o agente de IA não é
          avisado quando alguém aceita ou finaliza um atendimento.
        </Typography>
      )}

      {linhas.map((linha, i) => (
        // O índice como chave é o certo aqui: as linhas não têm identidade
        // própria (a lista é gravada inteira), e o React só precisa saber a
        // posição.
        // eslint-disable-next-line react/no-array-index-key
        <div className={classes.linha} key={i}>
          <TextField
            select
            size="small"
            margin="dense"
            variant="outlined"
            label="Conexão"
            className={classes.conexao}
            value={linha.whatsappId}
            onChange={(e) => mexer(i, { whatsappId: e.target.value })}
            InputLabelProps={{ shrink: true }}
          >
            <MenuItem value={TODAS}>Todas as conexões</MenuItem>
            {conexoes.map((conexao) => (
              <MenuItem key={conexao.id} value={String(conexao.id)}>
                {conexao.name}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            size="small"
            margin="dense"
            variant="outlined"
            label="URL"
            placeholder="https://..."
            className={classes.url}
            value={linha.url}
            onChange={(e) => mexer(i, { url: e.target.value })}
            InputLabelProps={{ shrink: true }}
          />

          <Tooltip title="Remover este webhook">
            <IconButton
              aria-label="Remover este webhook"
              size="small"
              style={{ marginTop: 12 }}
              onClick={() => remover(i)}
            >
              <DeleteOutlineOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </div>
      ))}

      <div className={classes.acoes}>
        <Button
          variant="outlined"
          color="primary"
          size="small"
          startIcon={<AddOutlinedIcon />}
          disabled={carregando || cheio}
          onClick={acrescentar}
        >
          Adicionar webhook
        </Button>

        <ButtonWithSpinner
          loading={salvando}
          variant="contained"
          color="primary"
          size="small"
          disabled={carregando}
          onClick={salvar}
        >
          Salvar
        </ButtonWithSpinner>
      </div>

      <FormHelperText>
        {cheio
          ? `Limite de ${MAXIMO_DE_WEBHOOKS} atingido. Toda mensagem recebida vira uma requisição por endereço.`
          : `"Todas as conexões" vale para a empresa inteira. Escolhendo uma conexão, só os eventos daquele número vão para esse endereço — é assim que dois agentes não pausam o contato um do outro. Até ${MAXIMO_DE_WEBHOOKS}.`}
      </FormHelperText>
    </div>
  );
};

export default AutomationWebhooks;
