import React, { useEffect, useState } from "react";

import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";

const useStyles = makeStyles((theme) => ({
  aviso: {
    marginTop: theme.spacing(0.5),
    fontSize: 12,
    lineHeight: 1.4,
    color: theme.palette.tintaSuave,
  },
  caro: {
    marginTop: theme.spacing(0.5),
    fontSize: 12,
    lineHeight: 1.4,
    fontWeight: 600,
    color: theme.palette.error.main,
  },
}));

/**
 * O texto do SMS de uma automação, com a conta do que ele vai custar.
 *
 * **O contador NÃO conta aqui.** Ele pergunta ao `POST /sms/preview`, que é o
 * mesmo código que cobra — um contador próprio no frontend divergiria, e a
 * divergência apareceria como "a tela disse 1 SMS e vieram 2 na fatura". É a
 * mesma razão de o contador da tela de campanhas já perguntar ao servidor.
 *
 * O aviso do acento não é firula: um único caractere fora do GSM-03.38 joga a
 * mensagem inteira para UCS-2, onde o segmento cai de 160 para 70 caracteres —
 * os mesmos 140 caracteres custam 1 segmento sem acento e 3 com. Errar isso não
 * dá erro em lugar nenhum: a mensagem sai e a fatura vem o dobro.
 */
const CampoDeSms = ({ value, onChange }) => {
  const classes = useStyles();
  const [contagem, setContagem] = useState(null);

  useEffect(() => {
    const texto = value || "";
    if (!texto.trim()) {
      setContagem(null);
      return undefined;
    }

    // Debounce: o campo é digitado letra a letra, e a prévia é uma requisição.
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.post("/sms/preview", { text: texto });
        setContagem(data);
      } catch (err) {
        // A conta é acessória: sem ela o campo continua funcionando, só sem o
        // aviso de custo. Derrubar o formulário por causa do contador seria
        // trocar um aviso por um bloqueio.
        setContagem(null);
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [value]);

  const unicode = contagem?.alfabeto === "unicode";
  const culpados = (contagem?.forcaramUnicode || []).join(" ");

  return (
    <>
      <TextField
        label="Mensagem do SMS"
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        variant="outlined"
        margin="dense"
        fullWidth
        multiline
        minRows={2}
        helperText="Use {{name}} para o nome do contato."
      />

      {contagem && (
        <Typography className={unicode ? classes.caro : classes.aviso}>
          {contagem.segmentos}{" "}
          {contagem.segmentos === 1 ? "segmento cobrado" : "segmentos cobrados"}{" "}
          · {contagem.caracteres} caracteres · cabem mais{" "}
          {contagem.restanteNoSegmento} neste segmento
          {unicode && (
            <>
              {" "}
              — o acento dobra a conta. Tirando {culpados} a mensagem volta a
              caber em 160 caracteres por segmento.
            </>
          )}
        </Typography>
      )}

      <Typography className={classes.aviso}>
        O SMS é cobrado na conta da sua empresa no provedor, a cada card que
        entrar nesta coluna. Quem pediu descadastro não recebe.
      </Typography>
    </>
  );
};

export default CampoDeSms;
