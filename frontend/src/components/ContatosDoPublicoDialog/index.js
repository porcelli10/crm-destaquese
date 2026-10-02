import React, { useEffect, useMemo, useState } from "react";

import Button from "@material-ui/core/Button";
import Checkbox from "@material-ui/core/Checkbox";
import CircularProgress from "@material-ui/core/CircularProgress";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import InputAdornment from "@material-ui/core/InputAdornment";
import List from "@material-ui/core/List";
import ListItem from "@material-ui/core/ListItem";
import ListItemIcon from "@material-ui/core/ListItemIcon";
import ListItemText from "@material-ui/core/ListItemText";
import Switch from "@material-ui/core/Switch";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import SearchIcon from "@material-ui/icons/Search";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  lista: {
    minHeight: 280,
    maxHeight: 380,
    overflow: "auto",
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 6,
    marginTop: theme.spacing(1),
  },
  vazio: {
    padding: theme.spacing(4, 2),
    textAlign: "center",
    color: theme.palette.tintaSuave,
  },
  rodape: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing(1),
    marginTop: theme.spacing(1),
    flexWrap: "wrap",
  },
}));

/**
 * Quantos contatos escolhidos à mão uma campanha aceita. Acima disso o caminho
 * é filtrar (etiqueta, funil, período) e tirar as exceções — escolher cinco mil
 * nomes um a um não é uso que a tela deva incentivar, e a lista viaja inteira no
 * corpo da requisição.
 */
export const LIMITE_DE_ESCOLHIDOS = 2000;

const ESPERA_DA_BUSCA_MS = 400;

const mais = (lista, id) => (lista.includes(id) ? lista : [...lista, id]);
const menos = (lista, id) => lista.filter((x) => x !== id);

/**
 * A lista de contatos em que a campanha se escolhe.
 *
 * Serve a dois pedidos com o MESMO componente e a MESMA consulta do disparo
 * (`POST /campaigns/audience/contacts`):
 *
 * - **`escolher`**: a base inteira, para marcar contatos um a um. O que fica
 *   marcado é o público (`somenteEscolhidos` + `contactIds`).
 * - **`revisar`**: o resultado do filtro atual, tudo marcado, para desmarcar
 *   quem não deve receber. Quem sai vai para `contactIdsExcluidos` e continua
 *   fora mesmo que o filtro volte a incluí-lo depois.
 *
 * Marcar e desmarcar grava na hora no filtro da campanha: não há "aplicar" no
 * fim, e fechar o diálogo não desfaz nada. É o que impede a pessoa de perder 40
 * marcações por fechar sem querer.
 */
const ContatosDoPublicoDialog = ({
  open,
  onClose,
  modo,
  filtros,
  onChangeFiltros,
}) => {
  const classes = useStyles();

  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [pagina, setPagina] = useState(1);
  const [soEscolhidos, setSoEscolhidos] = useState(false);
  const [dados, setDados] = useState({ total: 0, contatos: [], porPagina: 50 });
  const [carregando, setCarregando] = useState(false);

  const escolhidos = useMemo(
    () => (Array.isArray(filtros?.contactIds) ? filtros.contactIds : []),
    [filtros]
  );
  const tirados = useMemo(
    () =>
      Array.isArray(filtros?.contactIdsExcluidos)
        ? filtros.contactIdsExcluidos
        : [],
    [filtros]
  );

  /*
   * O que se CONSULTA. No modo revisar, as exclusões ficam de fora da consulta:
   * senão quem a pessoa acabou de tirar sumiria da lista e não teria como
   * voltar atrás.
   */
  const consulta = useMemo(() => {
    if (modo === "revisar") {
      // eslint-disable-next-line no-unused-vars
      const { contactIdsExcluidos, ...resto } = filtros || {};
      return resto;
    }
    return soEscolhidos
      ? { somenteEscolhidos: true, contactIds: escolhidos }
      : {};
  }, [modo, filtros, soEscolhidos, escolhidos]);

  // Serializado: `consulta` é um objeto novo a cada render e, por referência,
  // o efeito abaixo rodaria para sempre.
  const consultaSerializada = JSON.stringify(consulta);

  useEffect(() => {
    if (!open) return;
    setBusca("");
    setBuscaAplicada("");
    setPagina(1);
    setSoEscolhidos(false);
  }, [open]);

  useEffect(() => {
    const t = setTimeout(() => {
      setPagina(1);
      setBuscaAplicada(busca.trim());
    }, ESPERA_DA_BUSCA_MS);
    return () => clearTimeout(t);
  }, [busca]);

  useEffect(() => {
    if (!open) return undefined;

    let vivo = true;
    setCarregando(true);

    (async () => {
      try {
        const { data } = await api.post("/campaigns/audience/contacts", {
          filtros: JSON.parse(consultaSerializada),
          busca: buscaAplicada,
          pagina,
        });
        if (vivo) setDados(data);
      } catch (err) {
        if (vivo) toastError(err);
      } finally {
        if (vivo) setCarregando(false);
      }
    })();

    return () => {
      vivo = false;
    };
  }, [open, consultaSerializada, buscaAplicada, pagina]);

  const marcado = (contato) =>
    modo === "revisar"
      ? !tirados.includes(contato.id)
      : escolhidos.includes(contato.id);

  const alternar = (contato) => {
    if (modo === "revisar") {
      onChangeFiltros({
        ...filtros,
        contactIdsExcluidos: marcado(contato)
          ? mais(tirados, contato.id)
          : menos(tirados, contato.id),
      });
      return;
    }

    if (!marcado(contato) && escolhidos.length >= LIMITE_DE_ESCOLHIDOS) {
      toast.warn(
        `Uma campanha aceita até ${LIMITE_DE_ESCOLHIDOS.toLocaleString(
          "pt-BR"
        )} contatos escolhidos. Para mais que isso, filtre por etiqueta ou período.`
      );
      return;
    }

    onChangeFiltros({
      ...filtros,
      somenteEscolhidos: true,
      contactIds: marcado(contato)
        ? menos(escolhidos, contato.id)
        : mais(escolhidos, contato.id),
    });
  };

  const marcarPagina = (valor) => {
    const ids = dados.contatos.map((c) => c.id);

    if (modo === "revisar") {
      const novos = valor
        ? tirados.filter((id) => !ids.includes(id))
        : ids.reduce(mais, tirados);
      onChangeFiltros({ ...filtros, contactIdsExcluidos: novos });
      return;
    }

    const novos = valor ? ids.reduce(mais, escolhidos) : escolhidos.filter((id) => !ids.includes(id));

    if (novos.length > LIMITE_DE_ESCOLHIDOS) {
      toast.warn(
        `Uma campanha aceita até ${LIMITE_DE_ESCOLHIDOS.toLocaleString(
          "pt-BR"
        )} contatos escolhidos. Para mais que isso, filtre por etiqueta ou período.`
      );
      return;
    }

    onChangeFiltros({ ...filtros, somenteEscolhidos: true, contactIds: novos });
  };

  const totalDePaginas = Math.max(1, Math.ceil(dados.total / (dados.porPagina || 50)));

  const resumo =
    modo === "revisar"
      ? tirados.length
        ? `${tirados.length.toLocaleString("pt-BR")} tirado(s) da lista`
        : "Todos os contatos do filtro estão marcados"
      : `${escolhidos.length.toLocaleString("pt-BR")} contato(s) escolhido(s)`;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>
        {modo === "revisar" ? "Revisar quem recebe" : "Escolher contatos"}
      </DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" color="textSecondary">
          {modo === "revisar"
            ? "Estes são os contatos que o filtro alcança. Desmarque quem não deve receber esta campanha."
            : "Procure pelo nome ou pelo número e marque quem deve receber. Grupos não aparecem: a Meta não envia template para grupo."}
        </Typography>

        <TextField
          fullWidth
          autoFocus
          size="small"
          variant="outlined"
          margin="dense"
          placeholder="Buscar por nome ou número"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" color="disabled" />
              </InputAdornment>
            ),
          }}
          inputProps={{ "aria-label": "Buscar contato" }}
        />

        {modo === "escolher" && (
          <FormControlLabel
            control={
              <Switch
                color="primary"
                checked={soEscolhidos}
                onChange={(e) => {
                  setPagina(1);
                  setSoEscolhidos(e.target.checked);
                }}
              />
            }
            label="Ver só os escolhidos"
          />
        )}

        <div className={classes.lista}>
          {carregando && !dados.contatos.length ? (
            <div className={classes.vazio}>
              <CircularProgress size={22} />
            </div>
          ) : dados.contatos.length === 0 ? (
            <div className={classes.vazio}>
              {buscaAplicada
                ? "Nenhum contato com esse nome ou número."
                : soEscolhidos
                ? "Você ainda não escolheu ninguém."
                : "Nenhum contato."}
            </div>
          ) : (
            <List dense disablePadding>
              {dados.contatos.map((c) => (
                <ListItem
                  key={c.id}
                  button
                  onClick={() => alternar(c)}
                  aria-label={`${marcado(c) ? "Desmarcar" : "Marcar"} ${c.name || c.number}`}
                >
                  <ListItemIcon style={{ minWidth: 36 }}>
                    <Checkbox
                      edge="start"
                      color="primary"
                      checked={marcado(c)}
                      tabIndex={-1}
                      disableRipple
                    />
                  </ListItemIcon>
                  <ListItemText
                    primary={c.name || "(sem nome)"}
                    secondary={c.number}
                  />
                </ListItem>
              ))}
            </List>
          )}
        </div>

        <div className={classes.rodape}>
          <Typography variant="caption" color="textSecondary">
            {dados.total.toLocaleString("pt-BR")} contato(s)
            {buscaAplicada ? " na busca" : ""} · página {pagina} de{" "}
            {totalDePaginas}
          </Typography>
          <div>
            <Button
              size="small"
              disabled={pagina <= 1 || carregando}
              onClick={() => setPagina((p) => p - 1)}
            >
              Anterior
            </Button>
            <Button
              size="small"
              disabled={pagina >= totalDePaginas || carregando}
              onClick={() => setPagina((p) => p + 1)}
            >
              Próxima
            </Button>
          </div>
        </div>
      </DialogContent>
      <DialogActions>
        <Typography variant="body2" style={{ marginRight: "auto", marginLeft: 8 }}>
          {resumo}
        </Typography>
        <Button size="small" onClick={() => marcarPagina(true)} disabled={!dados.contatos.length}>
          Marcar a página
        </Button>
        <Button size="small" onClick={() => marcarPagina(false)} disabled={!dados.contatos.length}>
          Desmarcar a página
        </Button>
        <Button color="primary" variant="contained" onClick={onClose}>
          Concluir
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ContatosDoPublicoDialog;
