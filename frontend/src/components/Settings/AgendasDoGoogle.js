import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";

import Paper from "@material-ui/core/Paper";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import InputAdornment from "@material-ui/core/InputAdornment";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Switch from "@material-ui/core/Switch";
import SearchIcon from "@material-ui/icons/Search";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { makeStyles } from "@material-ui/core/styles";

import TableRowSkeleton from "../TableRowSkeleton";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import semAcento from "../../helpers/buscaSemAcento";

/*
 * Configurações › Agendas do Google — só da Empresa 1 (2026-12-04).
 *
 * A conta Google é compartilhada entre os clientes (uma conta, 80 agendas, uma
 * por cliente). Listar as 80 na aba Agendamentos de cada empresa deixava um
 * cliente ver e escolher a agenda de outro. Aqui o super-admin atribui a
 * agenda de cada empresa, de um lugar só, e a aba de cada empresa mostra só a
 * agenda dela. O acesso é conferido também no servidor.
 *
 * Layout: a agenda em uso É o valor do seletor (uma coluna só). Como coluna à
 * parte, o id cru de 90 caracteres das agendas antigas empurrava o seletor para
 * fora da tela. O servidor agora preenche o nome que faltava; se mesmo assim
 * não vier, o id aparece cortado com reticências, nunca esticando a tabela.
 */

const useStyles = makeStyles((theme) => ({
  root: {
    padding: theme.spacing(2),
  },
  topo: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing(2),
    flexWrap: "wrap",
    marginBottom: theme.spacing(2),
  },
  explicacao: {
    fontSize: "0.85rem",
    color: theme.palette.text.secondary,
    maxWidth: 640,
  },
  filtros: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(2),
    flexWrap: "wrap",
  },
  busca: {
    width: 300,
    [theme.breakpoints.down("xs")]: { width: "100%" },
  },
  tabela: {
    tableLayout: "fixed",
  },
  colEmpresa: { width: "32%" },
  colConta: { width: "26%" },
  colAgenda: { width: "42%" },
  celula: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  email: {
    fontSize: "0.8rem",
    color: theme.palette.tintaSuave,
  },
  semConexao: {
    fontStyle: "italic",
    color: theme.palette.tintaFraca || theme.palette.tintaSuave,
  },
  vazio: {
    padding: theme.spacing(3),
    textAlign: "center",
    color: theme.palette.tintaSuave,
  },
}));

const rotuloDaAgenda = (agenda) =>
  `${agenda.nome}${agenda.principal ? " (principal)" : ""}${
    agenda.podeEscrever === false ? " — somente leitura" : ""
  }`;

const AgendasDoGoogle = () => {
  const classes = useStyles();

  const [empresas, setEmpresas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [busca, setBusca] = useState("");
  const [soSemAgenda, setSoSemAgenda] = useState(false);

  // Agendas por empresa, buscadas só quando o seletor daquela empresa abre:
  // cada lista custa uma ida ao Google.
  const [agendasPorEmpresa, setAgendasPorEmpresa] = useState({});
  const [carregandoAgendas, setCarregandoAgendas] = useState(null);
  const [salvando, setSalvando] = useState(null);

  const carregarEmpresas = useCallback(async () => {
    setCarregando(true);
    try {
      const { data } = await api.get("/google-calendar/admin/companies");
      setEmpresas(data.companies || []);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregarEmpresas();
  }, [carregarEmpresas]);

  const filtradas = useMemo(() => {
    const termo = semAcento(busca.trim());
    const base = soSemAgenda ? empresas.filter((e) => !e.conectada) : empresas;
    if (!termo) return base;
    return base.filter((e) =>
      semAcento(
        `${e.companyName || ""} ${e.calendarNome || ""} ${e.email || ""}`
      ).includes(termo)
    );
  }, [empresas, busca, soSemAgenda]);

  const carregarAgendas = async (companyId) => {
    if (agendasPorEmpresa[companyId]) return;
    setCarregandoAgendas(companyId);
    try {
      const { data } = await api.get(
        `/google-calendar/admin/companies/${companyId}/calendars`
      );
      setAgendasPorEmpresa((atual) => ({
        ...atual,
        [companyId]: data.calendars || [],
      }));
    } catch (err) {
      toastError(err);
    } finally {
      setCarregandoAgendas(null);
    }
  };

  const trocarAgenda = async (empresa, agenda) => {
    if (!agenda?.id || agenda.id === empresa.calendarId) return;
    setSalvando(empresa.companyId);
    try {
      const { data: status } = await api.put(
        `/google-calendar/admin/companies/${empresa.companyId}/calendar`,
        { calendarId: agenda.id }
      );
      setEmpresas((atual) =>
        atual.map((e) =>
          e.companyId === empresa.companyId
            ? {
                ...e,
                conectada: true,
                email: status?.email || e.email,
                calendarId: agenda.id,
                calendarNome: agenda.nome,
              }
            : e
        )
      );
      toast.success(`${empresa.companyName}: agenda "${agenda.nome}" definida.`);
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(null);
    }
  };

  // O valor do seletor é a agenda em uso, mesmo antes de a lista ser buscada.
  const valorDoSeletor = (empresa) => {
    if (!empresa.calendarId) return null;
    const daLista = (agendasPorEmpresa[empresa.companyId] || []).find(
      (a) => a.id === empresa.calendarId
    );
    return (
      daLista || {
        id: empresa.calendarId,
        nome: empresa.calendarNome || empresa.calendarId,
      }
    );
  };

  return (
    <Paper variant="outlined" className={classes.root}>
      <div className={classes.topo}>
        <Typography className={classes.explicacao}>
          A conta Google é compartilhada entre os clientes. Escolha aqui qual
          agenda cada empresa usa — a aba Agendamentos de cada uma mostra só a
          agenda dela. Empresa sem agenda ainda passa a usar a conta
          compartilhada assim que você escolher.
        </Typography>
        <div className={classes.filtros}>
        <FormControlLabel
          control={
            <Switch
              size="small"
              color="primary"
              checked={soSemAgenda}
              onChange={(e) => setSoSemAgenda(e.target.checked)}
            />
          }
          label={`Só sem agenda (${empresas.filter((e) => !e.conectada).length})`}
        />
        <TextField
          className={classes.busca}
          variant="outlined"
          size="small"
          placeholder="Buscar empresa"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" color="disabled" />
              </InputAdornment>
            ),
          }}
          inputProps={{ "aria-label": "Buscar empresa" }}
        />
        </div>
      </div>

      <Table size="small" className={classes.tabela}>
        <TableHead>
          <TableRow>
            <TableCell className={classes.colEmpresa}>Empresa</TableCell>
            <TableCell className={classes.colConta}>Conta conectada</TableCell>
            <TableCell className={classes.colAgenda}>Agenda em uso</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {carregando ? (
            <TableRowSkeleton columns={3} />
          ) : filtradas.length === 0 ? (
            <TableRow>
              <TableCell colSpan={3} className={classes.vazio}>
                {empresas.length === 0
                  ? "Nenhuma empresa encontrada."
                  : busca
                  ? `Nenhuma empresa encontrada para "${busca}".`
                  : "Todas as empresas já têm agenda."}
              </TableCell>
            </TableRow>
          ) : (
            filtradas.map((empresa) => (
              <TableRow key={empresa.companyId}>
                <TableCell className={classes.celula} title={empresa.companyName}>
                  {empresa.companyName}
                </TableCell>
                <TableCell
                  className={`${classes.celula} ${classes.email}`}
                  title={empresa.email || ""}
                >
                  {empresa.conectada ? (
                    empresa.email || "—"
                  ) : (
                    <span className={classes.semConexao}>sem agenda ainda</span>
                  )}
                </TableCell>
                <TableCell>
                  <Autocomplete
                    size="small"
                    fullWidth
                    disableClearable
                    options={agendasPorEmpresa[empresa.companyId] || []}
                    loading={carregandoAgendas === empresa.companyId}
                    loadingText="Buscando agendas..."
                    noOptionsText="Nenhuma agenda"
                    getOptionLabel={rotuloDaAgenda}
                    getOptionSelected={(agenda, valor) =>
                      agenda.id === valor?.id
                    }
                    value={valorDoSeletor(empresa)}
                    disabled={salvando === empresa.companyId}
                    onOpen={() => carregarAgendas(empresa.companyId)}
                    onChange={(_, agenda) => trocarAgenda(empresa, agenda)}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        variant="outlined"
                        placeholder="Escolher agenda"
                      />
                    )}
                  />
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </Paper>
  );
};

export default AgendasDoGoogle;
