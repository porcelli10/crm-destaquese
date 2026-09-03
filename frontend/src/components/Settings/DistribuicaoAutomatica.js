import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import FormHelperText from "@material-ui/core/FormHelperText";
import IconButton from "@material-ui/core/IconButton";
import MenuItem from "@material-ui/core/MenuItem";
import Switch from "@material-ui/core/Switch";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import AddOutlinedIcon from "@material-ui/icons/AddOutlined";
import DeleteOutlineOutlinedIcon from "@material-ui/icons/DeleteOutlineOutlined";
import RestoreOutlinedIcon from "@material-ui/icons/RestoreOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ButtonWithSpinner from "../ButtonWithSpinner";

/*
 * Espelham `helpers/distribuicaoPorPeso` no backend. Duplicados de propósito e
 * só para a TELA: o servidor é quem recusa, e a cópia aqui existe para o campo
 * já nascer com a faixa certa em vez de deixar a pessoa descobrir no erro.
 */
const PESO_MINIMO = 1;
const PESO_MAXIMO = 100;
const MAXIMO_DE_ALVOS = 20;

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
    alignItems: "center",
    marginBottom: theme.spacing(1),
  },
  pessoa: {
    minWidth: 220,
    flex: 1,
  },
  peso: {
    width: 110,
  },
  percentual: {
    minWidth: 78,
    justifyContent: "center",
    fontVariantNumeric: "tabular-nums",
  },
  recebidos: {
    minWidth: 96,
    fontSize: "0.75rem",
    color: theme.palette.tintaFraca,
  },
  acoes: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "center",
    marginTop: theme.spacing(1),
    flexWrap: "wrap",
  },
  vazio: {
    fontSize: "0.8125rem",
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(1),
  },
}));

/**
 * O percentual de cada linha, calculado igual ao servidor.
 *
 * A tela precisa dele ANTES de salvar — é a única forma de a pessoa calibrar
 * os pesos vendo o efeito. Depois de salvar vale o número que o backend
 * devolve, que é o mesmo cálculo sobre os mesmos valores.
 *
 * Linha desativada e peso inválido ficam FORA do divisor: incluí-los faria a
 * soma dos percentuais mostrados dar menos de 100% sem a tela explicar por quê.
 */
const percentuais = (linhas) => {
  const validas = linhas.filter(
    (l) => l.active && Number(l.weight) >= PESO_MINIMO
  );
  const total = validas.reduce((s, l) => s + Number(l.weight), 0);
  if (!total) return {};

  const saida = {};
  validas.forEach((l) => {
    saida[l.userId] = Math.round((Number(l.weight) / total) * 1000) / 10;
  });
  return saida;
};

/**
 * Quem recebe os atendimentos novos, e em que proporção.
 *
 * A lista é gravada INTEIRA de uma vez (`PUT /ticket-distribution`), e não
 * linha a linha: a tela sabe dizer o estado final, e é só isso que ela sabe
 * dizer. Mesma decisão dos webhooks de automação e da régua de cobrança.
 */
const DistribuicaoAutomatica = () => {
  const classes = useStyles();

  const [linhas, setLinhas] = useState([]);
  const [usuarios, setUsuarios] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [zerando, setZerando] = useState(false);

  useEffect(() => {
    let vivo = true;

    const carregar = async () => {
      try {
        const [rateio, gente] = await Promise.all([
          api.get("/ticket-distribution"),
          api.get("/users/list"),
        ]);
        if (!vivo) return;

        setLinhas(
          (rateio.data || []).map((l) => ({
            userId: l.userId,
            weight: l.weight,
            active: l.active,
            assignedCount: l.assignedCount,
          }))
        );
        setUsuarios(gente.data || []);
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

  /*
   * A linha nova já vem com a primeira pessoa que AINDA NÃO está na régua.
   *
   * Nascendo vazia, o caminho mais provável é a pessoa acrescentar duas linhas
   * e receber "escolha um atendente" ao salvar. E oferecer alguém que já está
   * na lista produziria o erro de duplicata, que o servidor recusa.
   */
  const acrescentar = () => {
    const jaEstao = new Set(linhas.map((l) => l.userId));
    const livre = usuarios.find((u) => !jaEstao.has(u.id));
    setLinhas((atual) => [
      ...atual,
      { userId: livre ? livre.id : "", weight: 1, active: true },
    ]);
  };

  const remover = (i) => setLinhas((atual) => atual.filter((_, j) => j !== i));

  const aplicar = (dados) =>
    setLinhas(
      (dados || []).map((l) => ({
        userId: l.userId,
        weight: l.weight,
        active: l.active,
        assignedCount: l.assignedCount,
      }))
    );

  const salvar = async () => {
    setSalvando(true);
    try {
      const { data } = await api.put("/ticket-distribution", {
        // Linha sem pessoa escolhida não vai: acrescentar e desistir é o caso
        // mais comum, e recusar o salvamento inteiro por causa dela seria
        // implicância.
        rules: linhas
          .filter((l) => l.userId)
          .map((l) => ({
            userId: Number(l.userId),
            weight: Number(l.weight),
            active: l.active !== false,
          })),
      });

      aplicar(data);
      toast.success("Distribuição salva.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const zerar = async () => {
    setZerando(true);
    try {
      const { data } = await api.post("/ticket-distribution/reset");
      aplicar(data);
      toast.success("Contagem zerada.");
    } catch (err) {
      toastError(err);
    } finally {
      setZerando(false);
    }
  };

  const pct = percentuais(linhas);
  const cheio = linhas.length >= MAXIMO_DE_ALVOS;
  const nomeDe = (id) =>
    (usuarios.find((u) => u.id === id) || {}).name || `Usuário ${id}`;

  return (
    <div className={classes.raiz}>
      <Typography className={classes.legenda}>
        Quem recebe os atendimentos que chegam, e em que proporção. O peso é
        relativo — 5/3/2 diz o mesmo que 50/30/20 —, e o percentual ao lado é o
        que a régua entrega de verdade. Não é sorteio: a cada dez leads a
        divisão sai exatamente na proporção configurada.
      </Typography>

      {!carregando && !linhas.length && (
        <Typography className={classes.vazio}>
          Ninguém na lista — nenhum atendimento é distribuído, mesmo com a
          distribuição ligada acima.
        </Typography>
      )}

      {linhas.map((linha, i) => (
        <div className={classes.linha} key={i}>
          <TextField
            select
            className={classes.pessoa}
            label="Atendente"
            variant="outlined"
            size="small"
            value={linha.userId || ""}
            onChange={(e) => mexer(i, { userId: e.target.value })}
          >
            {usuarios.map((u) => (
              <MenuItem key={u.id} value={u.id}>
                {u.name}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            className={classes.peso}
            label="Peso"
            type="number"
            variant="outlined"
            size="small"
            value={linha.weight}
            inputProps={{ min: PESO_MINIMO, max: PESO_MAXIMO }}
            onChange={(e) => mexer(i, { weight: e.target.value })}
          />

          <Chip
            className={classes.percentual}
            size="small"
            variant="outlined"
            // Travessão, e não "0%", quando a linha está fora do rateio: zero
            // afirmaria uma fatia, e o que há é ausência de fatia.
            label={
              linha.active && pct[linha.userId] !== undefined
                ? `${pct[linha.userId]}%`
                : "—"
            }
          />

          <Tooltip
            title={
              linha.active
                ? "Recebendo. Desligue para tirar do rateio sem apagar o peso."
                : "Fora do rateio — o peso fica guardado."
            }
          >
            <Switch
              color="primary"
              checked={linha.active !== false}
              onChange={(e) => mexer(i, { active: e.target.checked })}
              inputProps={{ "aria-label": `Ativo no rateio: ${nomeDe(linha.userId)}` }}
            />
          </Tooltip>

          <span className={classes.recebidos}>
            {Number(linha.assignedCount || 0)} recebidos
          </span>

          <Tooltip title="Tirar da lista">
            <IconButton
              size="small"
              aria-label={`Tirar ${nomeDe(linha.userId)} do rateio`}
              onClick={() => remover(i)}
            >
              <DeleteOutlineOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </div>
      ))}

      <div className={classes.acoes}>
        <Button
          size="small"
          startIcon={<AddOutlinedIcon />}
          onClick={acrescentar}
          disabled={carregando || cheio}
        >
          Adicionar atendente
        </Button>

        <ButtonWithSpinner
          size="small"
          variant="contained"
          color="primary"
          loading={salvando}
          disabled={carregando}
          onClick={salvar}
        >
          Salvar distribuição
        </ButtonWithSpinner>

        <ButtonWithSpinner
          size="small"
          variant="outlined"
          color="primary"
          startIcon={<RestoreOutlinedIcon />}
          loading={zerando}
          disabled={carregando || !linhas.length}
          onClick={zerar}
        >
          Zerar contagem
        </ButtonWithSpinner>
      </div>

      <FormHelperText>
        {cheio
          ? `No máximo ${MAXIMO_DE_ALVOS} atendentes no rateio.`
          : "Mudar quem está na lista ou o peso de alguém zera a contagem sozinho — " +
            "sem isso, quem entra depois receberia todos os leads até alcançar os " +
            'demais. "Zerar contagem" serve para recomeçar sem mexer na régua.'}
      </FormHelperText>
    </div>
  );
};

export default DistribuicaoAutomatica;
