import React, { useEffect, useMemo, useState } from "react";

import Button from "@material-ui/core/Button";
import Checkbox from "@material-ui/core/Checkbox";
import CircularProgress from "@material-ui/core/CircularProgress";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import {
  GRUPOS_DO_MENU,
  CHAVE_MENU_OCULTO,
  lerMenuOculto,
  serializarMenuOculto,
} from "../../helpers/itensDoMenu";

const useStyles = makeStyles((theme) => ({
  intro: { color: theme.palette.tintaSuave, marginBottom: theme.spacing(2), maxWidth: 720 },
  grade: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
    gap: theme.spacing(2),
  },
  grupo: {
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 8,
    padding: theme.spacing(1.5, 2),
    background: theme.palette.superficie,
  },
  cabecalho: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: theme.spacing(0.5),
  },
  titulo: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "1.2px",
    textTransform: "uppercase",
    color: theme.palette.tintaFraca,
  },
  item: { display: "flex", margin: 0 },
  rodape: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(2),
    marginTop: theme.spacing(2),
  },
}));

/**
 * Configurações › Menu: o admin marca só as telas que a empresa usa. O que
 * fica desmarcado some do menu de TODOS os usuários dela (Settings
 * `menuItensOcultos`, lido pelo layout/MainListItems).
 *
 * Só tira do menu: as permissões não mudam e a tela continua abrindo por link
 * direto. Configurações não pode ser desmarcada (é daqui que se volta atrás).
 */
const MenuDaEmpresa = ({ settings }) => {
  const classes = useStyles();
  const [ocultos, setOcultos] = useState(() => new Set());
  const [salvo, setSalvo] = useState("[]");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!Array.isArray(settings)) return;
    const linha = settings.find((st) => st.key === CHAVE_MENU_OCULTO);
    const lidos = lerMenuOculto(linha?.value);
    setOcultos(lidos);
    setSalvo(serializarMenuOculto(lidos));
  }, [settings]);

  const mudou = useMemo(() => serializarMenuOculto(ocultos) !== salvo, [ocultos, salvo]);

  const visivel = (item) => item.rotas.every((r) => !ocultos.has(r));

  const marcar = (rotas, mostrar) => {
    setOcultos((atual) => {
      const novo = new Set(atual);
      rotas.forEach((r) => (mostrar ? novo.delete(r) : novo.add(r)));
      return novo;
    });
  };

  const salvar = async () => {
    setSalvando(true);
    try {
      const valor = serializarMenuOculto(ocultos);
      await api.put(`/settings/${CHAVE_MENU_OCULTO}`, { value: valor });
      setSalvo(valor);
      toast.success("Menu salvo. Vale para todos os usuários da empresa.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const totalOcultos = GRUPOS_DO_MENU.reduce(
    (n, g) => n + g.itens.filter((i) => !i.fixo && !visivel(i)).length,
    0
  );

  return (
    <div>
      <Typography className={classes.intro}>
        Marque só as telas que a empresa usa. As desmarcadas saem do menu de
        todos os usuários; um grupo sem nenhuma tela marcada some inteiro. Nada
        é apagado: marcar de novo traz a tela de volta. As permissões de cada
        perfil continuam valendo (quem não é admin segue sem ver Indicadores,
        por exemplo).
      </Typography>

      <div className={classes.grade}>
        {GRUPOS_DO_MENU.map((grupo) => {
          const editaveis = grupo.itens.filter((i) => !i.fixo);
          const todosMarcados = editaveis.every(visivel);
          return (
            <div key={grupo.id} className={classes.grupo}>
              <div className={classes.cabecalho}>
                <span className={classes.titulo}>{grupo.titulo}</span>
                <Button
                  size="small"
                  color="primary"
                  onClick={() =>
                    marcar(editaveis.flatMap((i) => i.rotas), !todosMarcados)
                  }
                >
                  {todosMarcados ? "Desmarcar todos" : "Marcar todos"}
                </Button>
              </div>
              {grupo.itens.map((item) => (
                <FormControlLabel
                  key={item.rotas[0]}
                  className={classes.item}
                  control={
                    <Checkbox
                      size="small"
                      color="primary"
                      checked={item.fixo || visivel(item)}
                      disabled={item.fixo}
                      onChange={(e) => marcar(item.rotas, e.target.checked)}
                    />
                  }
                  label={item.fixo ? `${item.rotulo} (sempre visível)` : item.rotulo}
                />
              ))}
            </div>
          );
        })}
      </div>

      <div className={classes.rodape}>
        <Button
          variant="contained"
          color="primary"
          onClick={salvar}
          disabled={!mudou || salvando}
        >
          {salvando ? <CircularProgress size={20} color="inherit" /> : "Salvar menu"}
        </Button>
        <Typography variant="body2" style={{ opacity: 0.7 }}>
          {totalOcultos === 0
            ? "Todas as telas estão no menu."
            : `${totalOcultos} tela(s) escondida(s).`}
        </Typography>
      </div>
    </div>
  );
};

export default MenuDaEmpresa;
