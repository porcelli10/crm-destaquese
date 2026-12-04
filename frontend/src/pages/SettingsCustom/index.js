import React, { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import Title from "../../components/Title";
import { makeStyles, Paper, Tabs, Tab } from "@material-ui/core";

import TabPanel from "../../components/TabPanel";

import SchedulesForm from "../../components/SchedulesForm";
import CompaniesManager from "../../components/CompaniesManager";
import HelpsManager from "../../components/HelpsManager";
import Options from "../../components/Settings/Options";
import CloseReasonsManager from "../../components/Settings/CloseReasonsManager";
import AgentFieldsManager from "../../components/Settings/AgentFieldsManager";
import MenuDaEmpresa from "../../components/Settings/MenuDaEmpresa";
import FiscalSettings from "../../components/Settings/FiscalSettings";
import AgendasDoGoogle from "../../components/Settings/AgendasDoGoogle";

import { i18n } from "../../translate/i18n.js";
import { toast } from "react-toastify";

import useCompanies from "../../hooks/useCompanies";
import useAuth from "../../hooks/useAuth.js";
import useSettings from "../../hooks/useSettings";

import OnlyForSuperUser from "../../components/OnlyForSuperUser";

const useStyles = makeStyles((theme) => ({
  root: {
    flex: 1,
    backgroundColor: theme.palette.background.paper,
  },
  mainPaper: {
    ...theme.scrollbarStyles,
    overflowY: "auto",
    flex: 1,
  },
  tab: {
    backgroundColor: theme.palette.options,
    borderRadius: 4,
  },
  paper: {
    ...theme.scrollbarStyles,
    overflowY: "auto",
    padding: theme.spacing(2),
    display: "flex",
    alignItems: "center",
    width: "100%",
  },
  container: {
    width: "100%",
    maxHeight: "100%",
  },
  control: {
    padding: theme.spacing(1),
  },
  textfield: {
    width: "100%",
  },
}));

const SettingsCustom = () => {
  const classes = useStyles();
  // "?tab=companies" vem do atalho da barra de cima (só do admin).
  const [tab, setTab] = useState(
    () => new URLSearchParams(window.location.search).get("tab") || "options"
  );
  // Clicar no atalho já estando em Configurações não remonta a página.
  const location = useLocation();
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("tab");
    if (t) setTab(t);
  }, [location.search]);
  const [schedules, setSchedules] = useState([]);
  const [company, setCompany] = useState({});
  const [loading, setLoading] = useState(false);
  const [currentUser, setCurrentUser] = useState({});
  const [settings, setSettings] = useState({});
  const [schedulesEnabled, setSchedulesEnabled] = useState(false);

  const { getCurrentUserInfo } = useAuth();
  const { find, updateSchedules } = useCompanies();
  const { getAll: getAllSettings } = useSettings();

  useEffect(() => {
    async function findData() {
      setLoading(true);
      try {
        const companyId = localStorage.getItem("companyId");
        const company = await find(companyId);
        const settingList = await getAllSettings();
        setCompany(company);
        setSchedules(company.schedules);
        setSettings(settingList);

        if (Array.isArray(settingList)) {
          const scheduleType = settingList.find(
            (d) => d.key === "scheduleType"
          );
          if (scheduleType) {
            setSchedulesEnabled(scheduleType.value === "company");
          }
        }

        const user = await getCurrentUserInfo();
        setCurrentUser(user);
      } catch (e) {
        toast.error(e);
      }
      setLoading(false);
    }
    findData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTabChange = (event, newValue) => {
      async function findData() {
        setLoading(true);
        try {
          const companyId = localStorage.getItem("companyId");
          const company = await find(companyId);
          const settingList = await getAllSettings();
          setCompany(company);
          setSchedules(company.schedules);
          setSettings(settingList);
  
          if (Array.isArray(settingList)) {
            const scheduleType = settingList.find(
              (d) => d.key === "scheduleType"
            );
            if (scheduleType) {
              setSchedulesEnabled(scheduleType.value === "company");
            }
          }
  
          const user = await getCurrentUserInfo();
          setCurrentUser(user);
        } catch (e) {
          toast.error(e);
        }
        setLoading(false);
      }
      findData();
      // eslint-disable-next-line react-hooks/exhaustive-deps

    setTab(newValue);
  };

  const handleSubmitSchedules = async (data) => {
    setLoading(true);
    try {
      setSchedules(data);
      await updateSchedules({ id: company.id, schedules: data });
      toast.success(i18n.t("settings.schedulesUpdated"));
    } catch (e) {
      toast.error(e);
    }
    setLoading(false);
  };

  const isSuper = () => {
    return currentUser.super;
  };

  // A conta Google é compartilhada entre os clientes: só a Empresa 1 (super ou
  // admin dela) atribui a agenda de cada empresa. O servidor confere de novo.
  const podeAgendasDoGoogle =
    Boolean(currentUser.super) ||
    (Number(currentUser.companyId) === 1 && currentUser.profile === "admin");

  return (
    <MainContainer className={classes.root}>
      <MainHeader>
        <Title>{i18n.t("settings.title")}</Title>
      </MainHeader>
      <Paper className={classes.mainPaper} elevation={1}>
        <Tabs
          value={tab}
          indicatorColor="primary"
          textColor="primary"
          scrollButtons="on"
          variant="scrollable"
          onChange={handleTabChange}
          className={classes.tab}
        >
          <Tab label={i18n.t("settings.tabs.options")} value={"options"} />
          {/* A lista de motivos e o interruptor que a torna obrigatória. Ficam
              juntos numa aba própria porque a exigência não faz sentido sem a
              lista — e a aba de Opções já é uma parede de interruptores. */}
          <Tab label="Motivos de finalização" value={"closeReasons"} />
          <Tab label="Ficha do cliente" value={"agentFields"} />
          {currentUser.profile === "admin" && <Tab label="Nota fiscal" value={"fiscal"} />}
          {currentUser.profile === "admin" && <Tab label="Menu" value={"menu"} />}
          {schedulesEnabled && <Tab label={i18n.t("settings.tabs.schedules")} value={"schedules"} />}
          {isSuper() ? <Tab label={i18n.t("settings.tabs.companies")} value={"companies"} /> : null}
          {isSuper() ? <Tab label={i18n.t("settings.tabs.helps")} value={"helps"} /> : null}
          {podeAgendasDoGoogle && <Tab label="Agendas do Google" value={"agendasGoogle"} />}
        </Tabs>
        <Paper className={classes.paper} elevation={0}>
          <TabPanel
            className={classes.container}
            value={tab}
            name={"schedules"}
          >
            <SchedulesForm
              loading={loading}
              onSubmit={handleSubmitSchedules}
              initialValues={schedules}
            />
          </TabPanel>
          <OnlyForSuperUser
            user={currentUser}
            yes={() => (
              <TabPanel
                className={classes.container}
                value={tab}
                name={"companies"}
              >
                <CompaniesManager />
              </TabPanel>
            )}
          />
          <OnlyForSuperUser
            user={currentUser}
            yes={() => (
              <TabPanel
                className={classes.container}
                value={tab}
                name={"helps"}
              >
                <HelpsManager />
              </TabPanel>
            )}
          />
          <TabPanel
            className={classes.container}
            value={tab}
            name={"closeReasons"}
          >
            <CloseReasonsManager />
          </TabPanel>
          <TabPanel
            className={classes.container}
            value={tab}
            name={"agentFields"}
          >
            <AgentFieldsManager />
          </TabPanel>
          {currentUser.profile === "admin" && (
            <TabPanel className={classes.container} value={tab} name={"fiscal"}>
              <FiscalSettings />
            </TabPanel>
          )}
          {currentUser.profile === "admin" && (
            <TabPanel className={classes.container} value={tab} name={"menu"}>
              <MenuDaEmpresa settings={settings} />
            </TabPanel>
          )}
          {podeAgendasDoGoogle && (
            <TabPanel className={classes.container} value={tab} name={"agendasGoogle"}>
              <AgendasDoGoogle />
            </TabPanel>
          )}
          <TabPanel className={classes.container} value={tab} name={"options"}>
            <Options settings={settings} />
          </TabPanel>
        </Paper>
      </Paper>
    </MainContainer>
  );
};

export default SettingsCustom;
