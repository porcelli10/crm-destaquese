import React, { useState } from "react";
import { makeStyles } from "@material-ui/core/styles";
import { Button, CircularProgress } from "@material-ui/core";
import SubjectOutlined from "@material-ui/icons/SubjectOutlined";

import api from "../../services/api";
import { i18n } from "../../translate/i18n";

const useStyles = makeStyles((theme) => ({
  area: {
    marginTop: 4,
  },

  botao: {
    textTransform: "none",
    fontSize: 12,
    padding: "2px 8px",
    minWidth: 0,
    color: theme.palette.tintaSuave,
  },

  texto: {
    marginTop: 4,
    padding: "6px 10px",
    borderRadius: 8,
    backgroundColor: theme.palette.superficie2,
    borderLeft: `2px solid ${theme.palette.bordaForte}`,
    color: theme.palette.tinta,
    fontSize: 13,
    lineHeight: 1.45,
    whiteSpace: "pre-wrap",
  },

  // O aviso anda JUNTO do texto, não num tooltip: quem lê precisa saber que
  // aquilo é aproximado no mesmo instante em que lê, não se passar o mouse.
  aviso: {
    display: "block",
    marginTop: 4,
    fontSize: 10,
    letterSpacing: 0.3,
    textTransform: "uppercase",
    color: theme.palette.tintaFraca,
  },

  recado: {
    marginTop: 4,
    fontSize: 12,
    color: theme.palette.tintaFraca,
  },
}));

/**
 * A transcrição de um áudio, sob demanda.
 *
 * Não é automática de propósito: são 147 áudios recebidos por dia e a maioria
 * nunca precisa ser lida. Transcrever custa CPU da mesma máquina que roda o
 * CRM, e quem precisa do texto pede.
 *
 * O resultado fica guardado na mensagem, então o botão some depois do primeiro
 * clique — inclusive para os outros atendentes, que recebem o texto por socket.
 */
const AudioTranscription = ({ message, disponivel }) => {
  const classes = useStyles();
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(null);

  // Vem do socket quando outra pessoa transcreve o mesmo áudio.
  const texto = message.transcription;
  const situacao = message.transcriptionStatus;

  const transcrever = async () => {
    setCarregando(true);
    setErro(null);
    try {
      await api.post(`/messages/${message.id}/transcription`);
      // O texto chega pelo socket e o componente redesenha sozinho — não há
      // estado local do resultado, que ficaria fora de sincronia com o de quem
      // está com a mesma conversa aberta.
    } catch (err) {
      setErro(i18n.t("messagesList.transcription.erro"));
    }
    setCarregando(false);
  };

  if (texto) {
    return (
      <div className={classes.area}>
        <div className={classes.texto}>{texto}</div>
        <span className={classes.aviso}>
          {i18n.t("messagesList.transcription.aviso")}
        </span>
      </div>
    );
  }

  if (situacao === "vazia") {
    return (
      <div className={classes.recado}>
        {i18n.t("messagesList.transcription.semFala")}
      </div>
    );
  }

  if (situacao === "sem_arquivo") {
    return (
      <div className={classes.recado}>
        {i18n.t("messagesList.transcription.semArquivo")}
      </div>
    );
  }

  // Sem o serviço configurado nesta instalação, o botão não existe: seria um
  // clique que sempre falha.
  if (!disponivel) return null;

  return (
    <div className={classes.area}>
      <Button
        size="small"
        className={classes.botao}
        startIcon={
          carregando ? (
            <CircularProgress size={12} />
          ) : (
            <SubjectOutlined fontSize="small" />
          )
        }
        onClick={transcrever}
        disabled={carregando}
      >
        {carregando
          ? i18n.t("messagesList.transcription.transcrevendo")
          : i18n.t("messagesList.transcription.botao")}
      </Button>
      {erro && <div className={classes.recado}>{erro}</div>}
    </div>
  );
};

export default AudioTranscription;
