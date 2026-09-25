import React, { useEffect, useRef, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import Typography from "@material-ui/core/Typography";
import Tooltip from "@material-ui/core/Tooltip";
import InfoOutlinedIcon from "@material-ui/icons/InfoOutlined";

import api from "../../services/api";

const useStyles = makeStyles(theme => ({
  caixa: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: theme.spacing(1),
    marginTop: theme.spacing(0.5),
  },
  aviso: {
    color: theme.palette.warning?.dark || "#8a6d00",
    display: "flex",
    alignItems: "center",
    gap: 4,
  },
  total: {
    fontWeight: 700,
  },
  info: {
    fontSize: 16,
  },
  // "Não sai" é mais grave que "custa mais": ganha fundo, e não só cor, para
  // não se perder ao lado do aviso de acento.
  bloqueado: {
    width: "100%",
    padding: theme.spacing(0.5, 1),
    borderRadius: 4,
    fontWeight: 700,
    color: "#B3261E",
    backgroundColor: "rgba(179,38,30,0.10)",
  },
}));

/**
 * Quantos SMS aquela mensagem vai custar, antes de disparar.
 *
 * A conta NÃO é feita aqui: o componente pergunta ao backend
 * (`POST /sms/preview`), que é o mesmo código que cobra de verdade. Um
 * contador próprio no frontend divergiria, e a divergência apareceria como
 * "a tela disse 1 SMS e vieram 2 na fatura" — impossível de provar depois.
 *
 * O `debounce` existe porque isso roda enquanto o usuário digita. Sem ele
 * seria uma requisição por tecla.
 */
const SmsSegmentCounter = ({ text, contactListId }) => {
  const classes = useStyles();
  const [previa, setPrevia] = useState(null);
  const [contacts, setContacts] = useState(0);
  const temporizador = useRef(null);

  // A contagem de contatos vem daqui, e não do modal, para acompanhar a troca
  // de lista no formulário sem o modal precisar vigiar o campo.
  useEffect(() => {
    if (!contactListId) {
      setContacts(0);
      return;
    }
    (async () => {
      try {
        const { data } = await api.get("/contact-list-items", {
          params: { contactListId, pageNumber: 1 },
        });
        setContacts(data?.count || 0);
      } catch (err) {
        setContacts(0);
      }
    })();
  }, [contactListId]);

  useEffect(() => {
    if (temporizador.current) clearTimeout(temporizador.current);

    if (!text) {
      setPrevia(null);
      return undefined;
    }

    temporizador.current = setTimeout(async () => {
      try {
        const { data } = await api.post("/sms/preview", { text, contacts });
        setPrevia(data);
      } catch (err) {
        // Silencioso de propósito: é um indicador auxiliar. Um toast de erro
        // a cada tecla digitada seria pior do que ficar sem o número.
        setPrevia(null);
      }
    }, 400);

    return () => {
      if (temporizador.current) clearTimeout(temporizador.current);
    };
  }, [text, contacts]);

  if (!previa) return null;

  const unicode = previa.alfabeto === "unicode";

  /*
   * O teto de caracteres do PROVEDOR da empresa. Passar dele não é "custa
   * mais": a mensagem **não sai** — o Dizparos recusa acima de 159 com um erro
   * que, até 25/09/2026, chegava ao CRM como "No valid messages found".
   */
  const teto = previa.limiteDoProvedor || 0;
  const naoSai = teto > 0 && previa.caracteres > teto;

  return (
    <div className={classes.caixa}>
      {naoSai && (
        <Typography variant="caption" className={classes.bloqueado}>
          Não vai ser enviada: {previa.caracteres} caracteres, e{" "}
          {previa.provedor || "o provedor"} aceita no máximo {teto}. Encurte em{" "}
          {previa.caracteres - teto}.
        </Typography>
      )}
      <Typography variant="caption" color="textSecondary">
        {previa.caracteres} caracteres · {previa.segmentos} SMS por contato
        {previa.restanteNoSegmento > 0 &&
          ` · cabem mais ${previa.restanteNoSegmento}`}
      </Typography>

      {contacts > 0 && (
        <Typography variant="caption" className={classes.total}>
          Total: {previa.totalSegments} SMS ({contacts} contatos)
        </Typography>
      )}

      {unicode && (
        <Tooltip
          title={
            `Os caracteres ${previa.forcaramUnicode.join(" ")} não existem no ` +
            `alfabeto padrão do SMS. Por causa deles a mensagem inteira passa a ` +
            `caber 70 caracteres por SMS em vez de 160 — ou seja, custa cerca do ` +
            `dobro. Trocar "ç" por "c" e "ã" por "a" reduz o custo pela metade.`
          }
        >
          <span className={classes.aviso}>
            <InfoOutlinedIcon className={classes.info} />
            <Typography variant="caption">
              acento dobra o custo ({previa.forcaramUnicode.slice(0, 5).join(" ")})
            </Typography>
          </span>
        </Tooltip>
      )}
    </div>
  );
};

export default SmsSegmentCounter;
