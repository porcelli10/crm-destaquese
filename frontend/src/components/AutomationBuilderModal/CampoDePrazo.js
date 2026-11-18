import React, { useEffect, useState } from "react";

import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import MenuItem from "@material-ui/core/MenuItem";
import Select from "@material-ui/core/Select";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";

import api from "../../services/api";

const UNIDADES = [
  { value: 1, label: "minutos" },
  { value: 60, label: "horas" },
  { value: 1440, label: "dias" },
];

const PRAZO_MINIMO_MIN = 5;

const minutosDoGatilho = (t) => {
  if (t?.minutes !== undefined && t?.minutes !== null && t?.minutes !== "") {
    return Number(t.minutes);
  }
  if (t?.days !== undefined && t?.days !== null && t?.days !== "") {
    return Number(t.days) * 1440;
  }
  return null;
};

const unidadeDoPrazo = (minutos) => {
  if (!minutos) return 60;
  if (minutos % 1440 === 0) return 1440;
  if (minutos % 60 === 0) return 60;
  return 1;
};

/**
 * O prazo do gatilho por tempo: um número, uma unidade, e o aviso do passivo.
 *
 * ## Por que a contagem do passivo está aqui
 *
 * A regra vale **só daqui para frente**: o card alerta se estourar o prazo
 * depois de a automação ser salva, e o que já estava parado fica quieto para
 * sempre. Sem dizer isso com número, "só daqui para frente" é uma frase — e
 * quem liga um alerta de 2h numa coluna cheia espera ver alertas na hora.
 *
 * O tamanho do passivo é real: medido em 2026-09-25, **13.953 dos 15.090
 * cards** em coluna estão lá há mais de 24 horas, com mediana de 267h.
 */
const CampoDePrazo = ({ gatilho, tagId, onChange, onChangeHorario }) => {
  // "Tempo na Coluna" num HORÁRIO fixo (2026-11-18): "no dia seguinte às
  // 08:00". Com atTime gravado, o servidor ignora os minutos.
  const modoHorario = gatilho?.type === "idle_column" && !!gatilho?.atTime;
  const minutos = modoHorario ? null : minutosDoGatilho(gatilho);
  const [unidade, setUnidade] = useState(() => unidadeDoPrazo(minutos));
  const [passivo, setPassivo] = useState(null);

  /*
   * A unidade acompanha o valor GRAVADO ao abrir a automação para editar, mas
   * nunca por cima da escolha de quem está mexendo agora: sem a dependência
   * só no gatilho, digitar "90" em minutos viraria "1h30" no meio da digitação
   * e o campo saltaria de valor embaixo do dedo.
   */
  useEffect(() => {
    setUnidade(unidadeDoPrazo(minutosDoGatilho(gatilho)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gatilho?.type]);

  const valor = minutos ? Math.round((minutos / unidade) * 100) / 100 : "";

  const soTempoNaColuna = gatilho?.type === "idle_column";

  useEffect(() => {
    /*
     * Só o "Tempo na Coluna" tem passivo a contar: o "Sem Interação" mede a
     * conversa, e a régua dele não tem janela — ele já roda uma vez por
     * período de inatividade, como sempre rodou.
     */
    if (!soTempoNaColuna || !tagId || !minutos || minutos < PRAZO_MINIMO_MIN) {
      setPassivo(null);
      return undefined;
    }

    let vivo = true;
    // Meio segundo: o campo é digitado, e uma consulta por tecla contaria a
    // coluna inteira a cada algarismo.
    const t = setTimeout(async () => {
      try {
        const { data } = await api.get("/kanban-automations/prazo-count", {
          params: { tagId, minutos },
        });
        if (vivo) setPassivo(data);
      } catch (e) {
        // A contagem é informação de apoio: falhar nela não pode impedir
        // ninguém de salvar a automação.
        if (vivo) setPassivo(null);
      }
    }, 500);

    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [soTempoNaColuna, tagId, minutos]);

  const seletorDeModo = soTempoNaColuna && onChangeHorario && (
    <FormControl variant="outlined" margin="dense" style={{ width: 210 }}>
      <InputLabel>Quando</InputLabel>
      <Select
        value={modoHorario ? "horario" : "tempo"}
        label="Quando"
        onChange={(e) => {
          if (e.target.value === "horario") {
            onChangeHorario({ atTime: "08:00", afterDays: 1, minutes: undefined, days: undefined });
          } else {
            onChangeHorario({ atTime: undefined, afterDays: undefined, minutes: 60 });
          }
        }}
      >
        <MenuItem value="tempo">Depois de um tempo</MenuItem>
        <MenuItem value="horario">Num horário fixo</MenuItem>
      </Select>
    </FormControl>
  );

  if (modoHorario) {
    const dias = Number(gatilho.afterDays) || "";
    return (
      <div style={{ marginTop: 4 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "flex-start", flexWrap: "wrap" }}>
          {seletorDeModo}
          <TextField
            label="Dias depois"
            type="number"
            value={dias}
            inputProps={{ min: 1, max: 30 }}
            onChange={(e) => {
              const n = Number(e.target.value);
              onChangeHorario({ afterDays: Number.isInteger(n) && n > 0 ? n : "" });
            }}
            variant="outlined"
            margin="dense"
            style={{ width: 120 }}
          />
          <TextField
            label="Às"
            type="time"
            value={gatilho.atTime || ""}
            onChange={(e) => onChangeHorario({ atTime: e.target.value })}
            variant="outlined"
            margin="dense"
            InputLabelProps={{ shrink: true }}
            style={{ width: 130 }}
          />
        </div>
        <Typography variant="caption" display="block" color="textSecondary">
          {dias === 1
            ? `Roda no dia seguinte ao que o card entrou nesta coluna, às ${gatilho.atTime || "--:--"} (horário de Brasília).`
            : `Roda ${dias || "N"} dias depois do dia em que o card entrou nesta coluna, às ${gatilho.atTime || "--:--"} (horário de Brasília).`}
          {" "}Cards que já estavam na coluna antes de salvar só rodam se o horário deles ainda não tiver passado.
        </Typography>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 4 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start", flexWrap: "wrap" }}>
        {seletorDeModo}
        <TextField
          label="Tempo"
          type="number"
          value={valor}
          inputProps={{ min: 1 }}
          onChange={(e) => {
            const bruto = Number(e.target.value);
            onChange(
              Number.isFinite(bruto) && bruto > 0
                ? Math.round(bruto * unidade)
                : ""
            );
          }}
          variant="outlined"
          margin="dense"
          style={{ width: 120 }}
        />
        <FormControl variant="outlined" margin="dense" style={{ width: 140 }}>
          <InputLabel>Unidade</InputLabel>
          <Select
            value={unidade}
            label="Unidade"
            onChange={(e) => {
              const nova = Number(e.target.value);
              setUnidade(nova);
              // O número que está na tela é reinterpretado na unidade nova —
              // "2" em horas vira "2" em dias, e não 0,03. É o que a pessoa
              // quer dizer ao trocar a unidade.
              if (valor) onChange(Math.round(Number(valor) * nova));
            }}
          >
            {UNIDADES.map((u) => (
              <MenuItem key={u.value} value={u.value}>
                {u.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </div>

      {minutos > 0 && minutos < PRAZO_MINIMO_MIN && (
        <Typography variant="caption" display="block" style={{ color: "#B00020" }}>
          {`O mínimo é ${PRAZO_MINIMO_MIN} minutos — abaixo disso a verificação (que passa de 5 em 5 min) não consegue ser pontual.`}
        </Typography>
      )}

      {soTempoNaColuna && (
        <Typography variant="caption" display="block" color="textSecondary">
          Conta desde a hora em que o card entrou nesta coluna — não desde a
          última mensagem.
        </Typography>
      )}

      {passivo && passivo.jaPassaram > 0 && (
        <Typography
          variant="caption"
          display="block"
          style={{ color: "#B26A00" }}
        >
          {`${passivo.jaPassaram} card(s) já passaram de ${passivo.prazo} nesta coluna e NÃO vão alertar — a regra vale a partir de agora. Os ${passivo.dentroDoPrazo} que ainda estão dentro do prazo alertam quando o completarem.`}
        </Typography>
      )}
    </div>
  );
};

export default CampoDePrazo;
