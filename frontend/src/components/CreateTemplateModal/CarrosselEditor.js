import React from "react";

import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import Select from "@material-ui/core/Select";
import MenuItem from "@material-ui/core/MenuItem";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import { makeStyles } from "@material-ui/core/styles";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import FileCopyOutlinedIcon from "@material-ui/icons/FileCopyOutlined";

import {
  MIN_CARDS,
  MAX_CARDS,
  MAX_BOTOES_DO_CARD,
  MAX_CARACTERES_DO_CARD,
  MAX_CARACTERES_DO_CORPO,
  MAX_CARACTERES_DO_BOTAO,
  TIPOS_DE_BOTAO,
  cardVazio,
  variaveisDe,
} from "../../helpers/carrosselDeTemplate";
import { formatoDoArquivo, rotuloDoFormato } from "../../helpers/midiaDeTemplate";

const useStyles = makeStyles((theme) => ({
  field: { marginBottom: theme.spacing(2) },
  secao: { marginTop: theme.spacing(1), marginBottom: theme.spacing(1) },
  dica: {
    display: "block",
    marginBottom: theme.spacing(2),
    color: theme.palette.text.secondary,
  },
  card: {
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 8,
    padding: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
    background: theme.palette.superficie,
  },
  topoDoCard: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: theme.spacing(1),
  },
  linha: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: theme.spacing(1),
    marginBottom: theme.spacing(2),
  },
  linhaDoBotao: {
    display: "flex",
    alignItems: "flex-start",
    gap: theme.spacing(1),
    marginBottom: theme.spacing(2),
  },
  tipoDoBotao: { minWidth: 160 },
}));

/**
 * O formulário do carrossel. Estado inteiro no pai (`valor` / `onChange`), para
 * o modal validar e montar a criação com a mesma fonte.
 *
 * Os BOTÕES são definidos uma vez para o carrossel: a Meta exige os mesmos
 * botões, na mesma ordem, em todos os cards. O que muda por card é o LINK de
 * cada botão de link — por isso o campo de link fica dentro do card.
 */
const CarrosselEditor = ({ valor, onChange }) => {
  const classes = useStyles();
  const { corpo, exemplosDoCorpo, cards, botoes } = valor;

  const set = (parcial) => onChange({ ...valor, ...parcial });
  const setCard = (i, parcial) =>
    set({ cards: cards.map((c, idx) => (idx === i ? { ...c, ...parcial } : c)) });

  const varsDoCorpo = variaveisDe(corpo);

  // Duplicar copia texto, exemplos e links, mas NÃO o arquivo: o card novo é
  // outro produto, e repetir a foto convidaria a esquecer de trocá-la.
  const duplicar = (i) => {
    if (cards.length >= MAX_CARDS) return;
    const copia = { ...cards[i], arquivo: null, exemplos: { ...cards[i].exemplos }, links: [...(cards[i].links || [])] };
    set({ cards: [...cards.slice(0, i + 1), copia, ...cards.slice(i + 1)] });
  };

  const removerBotao = (b) =>
    set({
      botoes: botoes.filter((_, idx) => idx !== b),
      cards: cards.map((c) => ({ ...c, links: (c.links || []).filter((_, idx) => idx !== b) })),
    });

  return (
    <>
      <TextField
        label="Texto principal (acima dos cards)"
        variant="outlined"
        fullWidth
        multiline
        minRows={3}
        className={classes.field}
        value={corpo}
        onChange={(e) => set({ corpo: e.target.value })}
        inputProps={{ maxLength: MAX_CARACTERES_DO_CORPO }}
        helperText={`Use {{1}}, {{2}}... para variáveis. ${corpo.length}/${MAX_CARACTERES_DO_CORPO}`}
      />
      {varsDoCorpo.map((v) => (
        <TextField
          key={v}
          label={`Exemplo para a variável {{${v}}}`}
          variant="outlined"
          fullWidth
          className={classes.field}
          value={exemplosDoCorpo[v] || ""}
          onChange={(e) => set({ exemplosDoCorpo: { ...exemplosDoCorpo, [v]: e.target.value } })}
        />
      ))}

      <Typography variant="subtitle2" className={classes.secao}>
        Botões dos cards
      </Typography>
      <Typography variant="caption" className={classes.dica}>
        De 1 a {MAX_BOTOES_DO_CARD} botões, iguais em todos os cards (regra da Meta: card sem botão é recusado). A resposta rápida
        chega como mensagem do cliente; o link abre a página que você informar em cada card.
      </Typography>
      {botoes.map((b, i) => (
        <div key={i} className={classes.linhaDoBotao}>
          <Select
            variant="outlined"
            className={classes.tipoDoBotao}
            value={b.tipo}
            onChange={(e) =>
              set({ botoes: botoes.map((x, idx) => (idx === i ? { ...x, tipo: e.target.value } : x)) })
            }
          >
            {Object.entries(TIPOS_DE_BOTAO).map(([tipo, rotulo]) => (
              <MenuItem key={tipo} value={tipo}>
                {rotulo}
              </MenuItem>
            ))}
          </Select>
          <TextField
            label={`Texto do botão ${i + 1}`}
            variant="outlined"
            fullWidth
            value={b.texto}
            onChange={(e) =>
              set({
                botoes: botoes.map((x, idx) =>
                  idx === i ? { ...x, texto: e.target.value.replace(/\s+/g, " ").slice(0, MAX_CARACTERES_DO_BOTAO) } : x
                ),
              })
            }
            helperText={`${b.texto.length}/${MAX_CARACTERES_DO_BOTAO}`}
          />
          <Button color="secondary" onClick={() => removerBotao(i)} disabled={botoes.length <= 1}>
            Remover
          </Button>
        </div>
      ))}
      {botoes.length < MAX_BOTOES_DO_CARD && (
        <Button
          color="primary"
          className={classes.field}
          onClick={() => set({ botoes: [...botoes, { tipo: "QUICK_REPLY", texto: "" }] })}
        >
          + Adicionar botão
        </Button>
      )}

      <Typography variant="subtitle2" className={classes.secao}>
        Cards ({cards.length} de {MAX_CARDS})
      </Typography>
      <Typography variant="caption" className={classes.dica}>
        De {MIN_CARDS} a {MAX_CARDS} cards. Todos com imagem (JPG/PNG até 5 MB) ou todos com vídeo
        (MP4 até 16 MB). A imagem enviada aqui é revisada pela Meta e é a que sai nos envios — dá para
        trocar na hora de enviar. A quantidade de cards fica fixa depois de aprovado.
      </Typography>

      {cards.map((card, i) => {
        const varsDoCard = variaveisDe(card.texto);
        return (
          <div key={i} className={classes.card}>
            <div className={classes.topoDoCard}>
              <Typography variant="subtitle2">Card {i + 1}</Typography>
              <div>
                <Tooltip title="Duplicar card">
                  <span>
                    <IconButton
                      size="small"
                      aria-label={`Duplicar card ${i + 1}`}
                      disabled={cards.length >= MAX_CARDS}
                      onClick={() => duplicar(i)}
                    >
                      <FileCopyOutlinedIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title="Remover card">
                  <span>
                    <IconButton
                      size="small"
                      aria-label={`Remover card ${i + 1}`}
                      disabled={cards.length <= MIN_CARDS}
                      onClick={() => set({ cards: cards.filter((_, idx) => idx !== i) })}
                    >
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              </div>
            </div>

            <div className={classes.linha}>
              <Button variant="outlined" component="label" size="small">
                {card.arquivo ? "Trocar mídia" : "Escolher imagem ou vídeo"}
                <input
                  type="file"
                  hidden
                  accept="image/jpeg,image/png,video/mp4"
                  onChange={(e) => setCard(i, { arquivo: e.target.files?.[0] || null })}
                />
              </Button>
              {card.arquivo && (
                <Typography variant="caption" noWrap>
                  {card.arquivo.name} ({rotuloDoFormato(formatoDoArquivo(card.arquivo))})
                </Typography>
              )}
            </div>

            <TextField
              label="Texto do card (opcional)"
              variant="outlined"
              fullWidth
              multiline
              minRows={2}
              className={classes.field}
              value={card.texto}
              onChange={(e) => setCard(i, { texto: e.target.value })}
              inputProps={{ maxLength: MAX_CARACTERES_DO_CARD }}
              helperText={`${card.texto.length}/${MAX_CARACTERES_DO_CARD}. Se um card tem texto, todos precisam ter. Com variável, escreva mais palavras em volta ("Produto {{1}}" sozinho a Meta recusa).`}
            />
            {varsDoCard.map((v) => (
              <TextField
                key={v}
                label={`Exemplo para a variável {{${v}}} do card`}
                variant="outlined"
                fullWidth
                className={classes.field}
                value={card.exemplos[v] || ""}
                onChange={(e) => setCard(i, { exemplos: { ...card.exemplos, [v]: e.target.value } })}
              />
            ))}

            {botoes.map((b, idx) =>
              b.tipo === "URL" ? (
                <TextField
                  key={idx}
                  label={`Link do botão "${b.texto || `Botão ${idx + 1}`}"`}
                  variant="outlined"
                  fullWidth
                  className={classes.field}
                  placeholder="https://"
                  value={card.links?.[idx] || ""}
                  onChange={(e) => {
                    const links = [...(card.links || [])];
                    links[idx] = e.target.value.trim();
                    setCard(i, { links });
                  }}
                />
              ) : null
            )}
          </div>
        );
      })}

      {cards.length < MAX_CARDS && (
        <Button
          color="primary"
          className={classes.field}
          onClick={() => set({ cards: [...cards, cardVazio()] })}
        >
          + Adicionar card
        </Button>
      )}
    </>
  );
};

export const carrosselVazio = () => ({
  corpo: "",
  exemplosDoCorpo: {},
  cards: [cardVazio(), cardVazio()],
  // Começa com um botão: a Meta recusa card sem nenhum.
  botoes: [{ tipo: "QUICK_REPLY", texto: "Quero saber mais" }],
});

export default CarrosselEditor;
