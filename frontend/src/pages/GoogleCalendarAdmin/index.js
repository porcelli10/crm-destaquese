import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";

import Paper from "@material-ui/core/Paper";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { makeStyles } from "@material-ui/core/styles";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import Title from "../../components/Title";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import api from "../../services/api";
import toastError from "../../errors/toastError";

/*
 * Tela central da Empresa 1: a agenda do Google de CADA empresa (2026-12-04).
 *
 * A conta Google é compartilhada entre os clientes (uma conta, 80 agendas, uma
 * por cliente). Listar as 80 na aba Agendamentos de cada empresa deixava um
 * cliente ver e escolher a agenda de outro. Agora o super-admin atribui a
 * agenda de cada empresa aqui, de um lugar só, e a aba de cada empresa mostra
 * apenas a agenda dela.
 *
 * O acesso é conferido no servidor (super / admin da Empresa 1); esta tela só
 * aparece no menu para esse perfil.
 */

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1),
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  aviso: {
    padding: theme.spacing(1.5),
    marginBottom: theme.spacing(1.5),
    border: `1px solid ${theme.palette.borda}`,
    borderLeft: `3px solid #682EE3`,
    borderRadius: 6,
    fontSize: "0.85rem",
    color: theme.palette.text.secondary,
  },
  seletor: {
    minWidth: 280,
    [theme.breakpoints.down("xs")]: { minWidth: 0, width: "100%" },
  },
  semAgenda: {
    color: theme.palette.tintaSuave,
    fontStyle: "italic",
  },
  email: {
    fontSize: "0.8rem",
    color: theme.palette.tintaSuave,
  },
}));

const rotuloDaAgenda = (agenda) =>
  `${agenda.nome}${agenda.principal ? " (principal)" : ""}${
    agenda.podeEscrever === false ? " — somente leitura" : ""
  }`;

const GoogleCalendarAdmin = () => {
  const classes = useStyles();

  const [empresas, setEmpresas] = useState([]);
  const [carregando, setCarregando] = useState(true);

  // Agendas por empresa, buscadas só quando o seletor daquela empresa abre:
  // cada lista custa uma ida ao Google, e são as mesmas ~80 agendas da conta.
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

  const trocarAgenda = async (companyId, agenda) => {
    if (!agenda?.id) return;
    setSalvando(companyId);
    try {
      await api.put(
        `/google-calendar/admin/companies/${companyId}/calendar`,
        { calendarId: agenda.id }
      );
      // Reflete na linha sem recarregar a lista inteira.
      setEmpresas((atual) =>
        atual.map((e) =>
          e.companyId === companyId
            ? { ...e, calendarId: agenda.id, calendarNome: agenda.nome }
            : e
        )
      );
      toast.success(`Agenda de ${agenda.nome} definida.`);
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(null);
    }
  };

  return (
    <MainContainer>
      <MainHeader>
        <Title
          subtitle="A conta Google é compartilhada entre os clientes. Escolha aqui qual agenda cada empresa usa — a aba Agendamentos de cada uma mostra só a agenda dela."
        >
          Agendas do Google
        </Title>
      </MainHeader>

      <Paper className={classes.mainPaper} variant="outlined">
        {!carregando && empresas.length === 0 ? (
          <Typography className={classes.aviso}>
            Nenhuma empresa conectou a agenda do Google ainda. A empresa conecta
            a conta na tela de Agendamentos; aqui você escolhe qual agenda ela
            usa.
          </Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Empresa</TableCell>
                <TableCell>Conta conectada</TableCell>
                <TableCell>Agenda em uso</TableCell>
                <TableCell>Escolher agenda</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {carregando ? (
                <TableRowSkeleton columns={4} />
              ) : (
                empresas.map((empresa) => (
                  <TableRow key={empresa.companyId}>
                    <TableCell>{empresa.companyName}</TableCell>
                    <TableCell className={classes.email}>
                      {empresa.email || "—"}
                    </TableCell>
                    <TableCell>
                      {/* Empresa conectada antes de 2026-12-04 tem id mas não o
                          nome em cache; mostra o id (verdadeiro) até ser
                          reescolhida, em vez de dizer "não escolhida". */}
                      {empresa.calendarNome ? (
                        empresa.calendarNome
                      ) : empresa.calendarId ? (
                        <span title={empresa.calendarId}>
                          {empresa.calendarId}
                        </span>
                      ) : (
                        <span className={classes.semAgenda}>
                          não escolhida
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Autocomplete
                        className={classes.seletor}
                        size="small"
                        disableClearable
                        options={agendasPorEmpresa[empresa.companyId] || []}
                        loading={carregandoAgendas === empresa.companyId}
                        loadingText="Buscando agendas..."
                        noOptionsText="Nenhuma agenda"
                        getOptionLabel={rotuloDaAgenda}
                        getOptionSelected={(agenda, valor) =>
                          agenda.id === valor?.id
                        }
                        value={
                          (agendasPorEmpresa[empresa.companyId] || []).find(
                            (a) => a.id === empresa.calendarId
                          ) || null
                        }
                        disabled={salvando === empresa.companyId}
                        onOpen={() => carregarAgendas(empresa.companyId)}
                        onChange={(_, agenda) =>
                          trocarAgenda(empresa.companyId, agenda)
                        }
                        renderInput={(params) => (
                          <TextField
                            {...params}
                            variant="outlined"
                            placeholder="Trocar agenda"
                          />
                        )}
                      />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
      </Paper>
    </MainContainer>
  );
};

export default GoogleCalendarAdmin;
