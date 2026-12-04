import React, { useState, useEffect, useMemo } from "react";
import {
  makeStyles,
  Paper,
  Grid,
  FormControl,
  InputLabel,
  MenuItem,
  TextField,
  Table,
  TableHead,
  TableBody,
  TableCell,
  TableRow,
  IconButton,
  InputAdornment,
  Select,
  Typography,
  Tooltip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
} from "@material-ui/core";
import BuildOutlinedIcon from "@material-ui/icons/BuildOutlined";
import VpnKeyOutlinedIcon from "@material-ui/icons/VpnKeyOutlined";
import copiarTexto from "../../helpers/copiarTexto";
import { Formik, Form, Field } from "formik";
import ButtonWithSpinner from "../ButtonWithSpinner";
import ConfirmationModal from "../ConfirmationModal";

import { Edit as EditIcon } from "@material-ui/icons";
import SearchIcon from "@material-ui/icons/Search";
import BusinessOutlinedIcon from "@material-ui/icons/BusinessOutlined";
import VisibilityOutlinedIcon from "@material-ui/icons/VisibilityOutlined";
import PauseCircleOutlineIcon from "@material-ui/icons/PauseCircleOutline";
import PlayCircleOutlineIcon from "@material-ui/icons/PlayCircleOutline";
import toastError from "../../errors/toastError";
import { entrarNaEmpresa } from "../../helpers/visitaEmpresa";

import { toast } from "react-toastify";
import useCompanies from "../../hooks/useCompanies";
import ModalUsers from "../ModalUsers";
import api from "../../services/api";
import { head, isArray, has } from "lodash";
import { useDate } from "../../hooks/useDate";
import EmptyState from "../EmptyState";
import { casaComBusca } from "../../helpers/buscaDeEmpresas";

import { i18n } from "../../translate/i18n";
// A empresa administradora nunca é pausada (o servidor também recusa).
const EMPRESA_ADMIN = 1;
const ehAdmin = (id) => Number(id) === EMPRESA_ADMIN;

const useStyles = makeStyles((theme) => ({
  root: {
    width: "100%",
  },
  mainPaper: {
    width: "100%",
    flex: 1,
    padding: theme.spacing(2),
  },
  fullWidth: {
    width: "100%",
  },
  tableContainer: {
    width: "100%",
    overflowX: "scroll",
    ...theme.scrollbarStyles,
  },
  textfield: {
    width: "100%",
  },
  textRight: {
    textAlign: "right",
  },
  row: {
    paddingTop: theme.spacing(2),
    paddingBottom: theme.spacing(2),
  },
  control: {
    paddingRight: theme.spacing(1),
    paddingLeft: theme.spacing(1),
  },
  buttonContainer: {
    textAlign: "right",
    padding: theme.spacing(1),
  },
  barraDaLista: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing(2),
    flexWrap: "wrap",
    marginBottom: theme.spacing(1),
  },
  busca: {
    minWidth: 260,
  },
  contagem: {
    fontSize: "0.8125rem",
    color: theme.palette.tintaSuave,
  },
}));

/**
 * Colunas da tabela, para o `colSpan` do estado vazio.
 *
 * Ele tem de subir junto com o `TableHead` e com a linha — a armadilha ja
 * documentada no padrao das telas de listagem, onde varias pediam um numero
 * que nao batia com a tabela e transbordavam.
 */
const COLUNAS_DA_TABELA = 8;

export function CompanyForm(props) {
  const { onSubmit, onDelete, onCancel, initialValue, loading } = props;
  const classes = useStyles();
  const [modalUser, setModalUser] = useState(false);
  const [firstUser, setFirstUser] = useState({});

  /*
   * Plano, vencimento e recorrência saíram do cadastro em 2026-08-17: a
   * Destaque-se não controla assinatura dentro do CRM. As colunas continuam no
   * banco com o que já estava gravado, mas nada as lê — quem decide se uma
   * empresa opera é o `status`.
   */
  const [record, setRecord] = useState({
    name: "",
    email: "",
    phone: "",
    googleReviewUrl: "",
    status: true,
    campaignsEnabled: false,
    ...initialValue,
  });

  useEffect(() => {
    setRecord((prev) => ({
      ...prev,
      ...initialValue,
    }));
  }, [initialValue]);

  const handleSubmit = async (data) => {
    onSubmit(data);
    setRecord({ ...initialValue });
  };

  const handleOpenModalUsers = async () => {
    try {
      const { data } = await api.get("/users/list", {
        params: {
          companyId: initialValue.id,
        },
      });
      if (isArray(data) && data.length) {
        setFirstUser(head(data));
      }
      setModalUser(true);
    } catch (e) {
      toast.error(e);
    }
  };

  const handleCloseModalUsers = () => {
    setFirstUser({});
    setModalUser(false);
  };

  return (
    <>
      <ModalUsers
        userId={firstUser.id}
        companyId={initialValue.id}
        open={modalUser}
        onClose={handleCloseModalUsers}
      />
      <Formik
        enableReinitialize
        className={classes.fullWidth}
        initialValues={record}
        onSubmit={(values, { resetForm }) =>
          setTimeout(() => {
            handleSubmit(values);
            resetForm();
          }, 500)
        }
      >
        {(values, setValues) => (
          <Form className={classes.fullWidth}>
            <Grid spacing={2} justifyContent="flex-end" container>
              <Grid xs={12} sm={6} md={4} item>
                <Field
                  as={TextField}
                  label={i18n.t("settings.company.form.name")}
                  name="name"
                  variant="outlined"
                  className={classes.fullWidth}
                  margin="dense"
                />
              </Grid>
              <Grid xs={12} sm={6} md={2} item>
                <Field
                  as={TextField}
                  label={i18n.t("settings.company.form.email")}
                  name="email"
                  variant="outlined"
                  className={classes.fullWidth}
                  margin="dense"
                  required
                />
              </Grid>
              <Grid xs={12} sm={6} md={2} item>
                <Field
                  as={TextField}
                  label={i18n.t("settings.company.form.phone")}
                  name="phone"
                  variant="outlined"
                  className={classes.fullWidth}
                  margin="dense"
                />
              </Grid>
              <Grid xs={12} sm={6} md={2} item>
                <FormControl margin="dense" variant="outlined" fullWidth>
                  <InputLabel htmlFor="status-selection">
                    {i18n.t("settings.company.form.status")}
                  </InputLabel>
                  <Field
                    as={Select}
                    id="status-selection"
                    label={i18n.t("settings.company.form.status")}
                    labelId="status-selection-label"
                    name="status"
                    margin="dense"
                    disabled={ehAdmin(record.id)}
                  >
                    <MenuItem value={true}>Ativa</MenuItem>
                    <MenuItem value={false}>Pausada (sem acesso)</MenuItem>
                  </Field>
                </FormControl>
              </Grid>
              <Grid xs={12} sm={6} md={2} item>
                <FormControl margin="dense" variant="outlined" fullWidth>
                  <InputLabel htmlFor="status-selection">{i18n.t("settings.company.form.campanhas")}</InputLabel>
                  <Field
                    as={Select}
                    id="campaigns-selection"
                    label={i18n.t("settings.company.form.campanhas")}
                    labelId="campaigns-selection-label"
                    name="campaignsEnabled"
                    margin="dense"
                  >
                    <MenuItem value={true}>{i18n.t("settings.company.form.enabled")}</MenuItem>
                    <MenuItem value={false}>{i18n.t("settings.company.form.disabled")}</MenuItem>
                  </Field>
                </FormControl>
              </Grid>
              <Grid xs={12} md={6} item>
                <Field
                  as={TextField}
                  label="Link de avaliação do Google"
                  name="googleReviewUrl"
                  placeholder="https://g.page/r/.../review"
                  helperText="Usado nos templates de avaliação do Google (criados com a conexão oficial e pelo modelo de Kanban)."
                  variant="outlined"
                  className={classes.fullWidth}
                  margin="dense"
                />
              </Grid>
              <Grid xs={12} item>
                <Grid justifyContent="flex-end" spacing={1} container>
                  <Grid xs={4} md={1} item>
                    <ButtonWithSpinner
                      className={classes.fullWidth}
                      style={{ marginTop: 7 }}
                      loading={loading}
                      onClick={() => onCancel()}
                      variant="contained"
                    >
                      {i18n.t("settings.company.buttons.clear")}
                    </ButtonWithSpinner>
                  </Grid>
                  {record.id !== undefined ? (
                    <>
                      <Grid xs={6} md={1} item>
                        <ButtonWithSpinner
                          style={{ marginTop: 7 }}
                          className={classes.fullWidth}
                          loading={loading}
                          onClick={() => onDelete(record)}
                          variant="contained"
                          color="secondary"
                        >
                          {i18n.t("settings.company.buttons.delete")}
                        </ButtonWithSpinner>
                      </Grid>
                      <Grid xs={6} md={1} item>
                        <ButtonWithSpinner
                          style={{ marginTop: 7 }}
                          className={classes.fullWidth}
                          loading={loading}
                          onClick={() => handleOpenModalUsers()}
                          variant="contained"
                          color="primary"
                        >
                          {i18n.t("settings.company.buttons.user")}
                        </ButtonWithSpinner>
                      </Grid>
                    </>
                  ) : null}
                  <Grid xs={6} md={1} item>
                    <ButtonWithSpinner
                      className={classes.fullWidth}
                      style={{ marginTop: 7 }}
                      loading={loading}
                      type="submit"
                      variant="contained"
                      color="primary"
                    >
                      {i18n.t("settings.company.buttons.save")}
                    </ButtonWithSpinner>
                  </Grid>
                </Grid>
              </Grid>
            </Grid>
          </Form>
        )}
      </Formik>
    </>
  );
}

export function CompaniesManagerGrid(props) {
  const { records, onSelect, buscando, onAlternarPausa, onEntrarComEdicao, onRedefinirSenha } = props;
  const classes = useStyles();
  const { dateToClient } = useDate();

  const renderStatus = (row) => {
    return row.status === false ? (
      <span style={{ color: "#C62828", fontWeight: 600 }}>Pausada</span>
    ) : (
      "Ativa"
    );
  };

  const renderCampaignsStatus = (row) => {
    if (
      has(row, "settings") &&
      isArray(row.settings) &&
      row.settings.length > 0
    ) {
      const setting = row.settings.find((s) => s.key === "campaignsEnabled");
      if (setting) {
        return setting.value === "true" ? i18n.t("settings.company.form.enabled") : i18n.t("settings.company.form.disabled");
      }
    }
    return i18n.t("settings.company.form.disabled")
  };

  /*
   * O realce amarelo/laranja/vermelho por proximidade do vencimento saiu em
   * 2026-08-17, junto com o próprio vencimento: pintar a lista por uma data
   * que não produz mais efeito nenhum seria alarme sem consequência.
   */

  return (
    <Paper className={classes.tableContainer}>
      <Table
        className={classes.fullWidth}
        size="small"
        aria-label="a dense table"
      >
        <TableHead>
          <TableRow>
            <TableCell align="center" style={{ width: "1%" }}>
              #
            </TableCell>
            {/*
              O ID e a forma como esta operacao NOMEIA a empresa — relatorio,
              script e documentacao dizem "empresa 9", "empresa 21". Sem a
              coluna, poder buscar por id seria meia funcionalidade: o
              resultado chegaria sem como conferir de qual empresa e.
            */}
            <TableCell align="center" style={{ width: "1%" }}>
              ID
            </TableCell>
            <TableCell align="left">{i18n.t("settings.company.form.name")}</TableCell>
            <TableCell align="left">{i18n.t("settings.company.form.email")}</TableCell>
            <TableCell align="left">{i18n.t("settings.company.form.phone")}</TableCell>
            <TableCell align="left">{i18n.t("settings.company.form.campanhas")}</TableCell>
            <TableCell align="left">{i18n.t("settings.company.form.status")}</TableCell>
            <TableCell align="left">{i18n.t("settings.company.form.createdAt")}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {/*
            Lista vazia e busca sem resultado dizem coisas DIFERENTES: uma pede
            para cadastrar, a outra para corrigir o termo. Um texto so mandaria
            cadastrar uma empresa que ja existe e so nao casou com a busca.
          */}
          {records.length === 0 && (
            <EmptyState
              colSpan={COLUNAS_DA_TABELA}
              icon={<BusinessOutlinedIcon />}
              title={
                buscando ? "Nenhuma empresa encontrada" : "Nenhuma empresa ainda"
              }
              description={
                buscando
                  ? "Procure pelo nome, pelo e-mail, pelo telefone ou pelo numero da empresa."
                  : "Cadastre a primeira empresa no formulario acima."
              }
            />
          )}
          {records.map(row => (
            <TableRow key={row.id}>
              <TableCell align="center" style={{ width: "1%" }}>
                <IconButton
                  onClick={() => onSelect(row)}
                  aria-label={`Editar ${row.name || "empresa"}`}
                >
                  <EditIcon />
                </IconButton>
                {String(row.id) !== String(localStorage.getItem("companyId")) && (
                  <Tooltip title="Ver esta empresa (somente leitura)">
                    <IconButton
                      onClick={() => entrarNaEmpresa(row).catch(toastError)}
                      aria-label={`Ver ${row.name || "empresa"} em modo leitura`}
                    >
                      <VisibilityOutlinedIcon />
                    </IconButton>
                  </Tooltip>
                )}
                {String(row.id) !== String(localStorage.getItem("companyId")) && onEntrarComEdicao && (
                  <Tooltip title="Entrar com edição (como o admin da empresa)">
                    <IconButton
                      onClick={() => onEntrarComEdicao(row)}
                      aria-label={`Entrar em ${row.name || "empresa"} com edição`}
                    >
                      <BuildOutlinedIcon />
                    </IconButton>
                  </Tooltip>
                )}
                {onRedefinirSenha && (
                  <Tooltip title="Redefinir a senha do admin desta empresa">
                    <IconButton
                      onClick={() => onRedefinirSenha(row)}
                      aria-label={`Redefinir senha de ${row.name || "empresa"}`}
                    >
                      <VpnKeyOutlinedIcon />
                    </IconButton>
                  </Tooltip>
                )}
                {!ehAdmin(row.id) && onAlternarPausa && (
                  <Tooltip
                    title={
                      row.status === false
                        ? "Reativar o acesso ao CRM"
                        : "Pausar: ninguém desta empresa consegue entrar no CRM"
                    }
                  >
                    <IconButton
                      onClick={() => onAlternarPausa(row)}
                      aria-label={`${row.status === false ? "Reativar" : "Pausar"} ${row.name || "empresa"}`}
                    >
                      {row.status === false ? (
                        <PlayCircleOutlineIcon style={{ color: "#2E7D32" }} />
                      ) : (
                        <PauseCircleOutlineIcon />
                      )}
                    </IconButton>
                  </Tooltip>
                )}
              </TableCell>
              <TableCell align="center">{row.id}</TableCell>
              <TableCell align="left">{row.name || "-"}</TableCell>
              <TableCell align="left">{row.email || "-"}</TableCell>
              <TableCell align="left">{row.phone || "-"}</TableCell>
              <TableCell align="left">{renderCampaignsStatus(row)}</TableCell>
              <TableCell align="left">{renderStatus(row)}</TableCell>
              <TableCell align="left">{dateToClient(row.createdAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Paper>
  );
}

export default function CompaniesManager() {
  const classes = useStyles();
  const { list, save, update, remove } = useCompanies();

  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [empresaParaPausa, setEmpresaParaPausa] = useState(null);
  // Visita com edição e senha temporária (2026-12-04).
  const [empresaParaEdicao, setEmpresaParaEdicao] = useState(null);
  const [empresaParaSenha, setEmpresaParaSenha] = useState(null);
  const [senhaGerada, setSenhaGerada] = useState(null); // { email, senha, nome, empresa }

  const redefinirSenha = async () => {
    const alvo = empresaParaSenha;
    setEmpresaParaSenha(null);
    if (!alvo) return;
    try {
      const { data } = await api.post(`/companies/${alvo.id}/reset-password`);
      setSenhaGerada({ ...data, empresa: alvo.name });
    } catch (err) {
      toastError(err);
    }
  };
  const [loading, setLoading] = useState(false);
  const [records, setRecords] = useState([]);
  const [busca, setBusca] = useState("");
  const [record, setRecord] = useState({
    name: "",
    email: "",
    phone: "",
    googleReviewUrl: "",
    status: true,
    campaignsEnabled: false,
  });

  useEffect(() => {
    loadPlans();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadPlans = async () => {
    setLoading(true);
    try {
      const companyList = await list();
      setRecords(companyList);
    } catch (e) {
      toast.error(i18n.t("settings.company.toasts.errorList"));
    }
    setLoading(false);
  };

  const handleSubmit = async (data) => {
    setLoading(true);
    try {
      if (data.id !== 0 && data.id !== undefined) {
        await update(data);
      } else {
        await save(data);
      }

      await loadPlans();
      handleCancel();
      toast.success(i18n.t("settings.company.toasts.success"));
    } catch (e) {
      toast.error(
        e?.response?.data?.error || i18n.t("settings.company.toasts.error")
      );
    }
    setLoading(false);
  };

  /*
   * Pausar corta o acesso da equipe da empresa ao CRM na hora (login, sessão
   * aberta e tempo real). Mensagens dos clientes continuam sendo recebidas, e
   * o agente de IA e as integrações por token seguem funcionando.
   */
  const alternarPausa = async () => {
    const alvo = empresaParaPausa;
    setEmpresaParaPausa(null);
    if (!alvo) return;
    const pausar = alvo.status !== false;
    setLoading(true);
    try {
      await api.put(`/companies/${alvo.id}`, { id: alvo.id, status: !pausar });
      await loadPlans();
      toast.success(pausar ? `${alvo.name} pausada.` : `${alvo.name} reativada.`);
    } catch (e) {
      toastError(e);
    }
    setLoading(false);
  };

  const handleDelete = async () => {
    setLoading(true);
    try {
      await remove(record.id);
      await loadPlans();
      handleCancel();
      toast.success(i18n.t("settings.company.toasts.success"));
    } catch (e) {
      toast.error(i18n.t("settings.company.toasts.errorOperation"));
    }
    setLoading(false);
  };

  const handleOpenDeleteDialog = () => {
    setShowConfirmDialog(true);
  };

  const handleCancel = () => {
    setRecord((prev) => ({
      ...prev,
      id: undefined,
      name: "",
      email: "",
      phone: "",
      googleReviewUrl: "",
      status: true,
      campaignsEnabled: false,
    }));
  };

  /*
   * O filtro e NA TELA, e nao uma consulta ao servidor.
   *
   * `GET /companies/list` ja devolve TODAS as empresas numa requisicao so —
   * eram 38 em 2026-09-03 —, entao elas estao na memoria antes de alguem
   * digitar a primeira letra. Buscar no servidor custaria uma requisicao por
   * tecla (com o debounce que isso obriga a acertar) para filtrar uma lista
   * que ja chegou inteira.
   *
   * A conta muda no dia em que `/companies/list` passar a paginar: ai o filtro
   * tem de ir junto, senao ele descreveria so a pagina baixada — o mesmo erro
   * que uma contagem de coluna que so conta o que foi montado.
   */
  const filtradas = useMemo(
    () => records.filter(empresa => casaComBusca(empresa, busca)),
    [records, busca]
  );

  const handleSelect = (data) => {
    let campaignsEnabled = false;

    const setting = data.settings.find(
      (s) => s.key.indexOf("campaignsEnabled") > -1
    );
    if (setting) {
      campaignsEnabled =
        setting.value === "true" || setting.value === "enabled";
    }

    setRecord((prev) => ({
      ...prev,
      id: data.id,
      name: data.name || "",
      phone: data.phone || "",
      email: data.email || "",
      googleReviewUrl: data.googleReviewUrl || "",
      status: data.status === false ? false : true,
      campaignsEnabled,
    }));
  };

  return (
    <Paper className={classes.mainPaper} elevation={0}>
      <Grid spacing={2} container>
        <Grid xs={12} item>
          <CompanyForm
            initialValue={record}
            onDelete={handleOpenDeleteDialog}
            onSubmit={handleSubmit}
            onCancel={handleCancel}
            loading={loading}
          />
        </Grid>
        <Grid xs={12} item>
          <div className={classes.barraDaLista}>
            <TextField
              className={classes.busca}
              placeholder="Buscar empresa"
              variant="outlined"
              size="small"
              value={busca}
              onChange={e => setBusca(e.target.value)}
              inputProps={{ "aria-label": "Buscar empresa" }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" color="disabled" />
                  </InputAdornment>
                ),
              }}
            />
            {/*
              A contagem diz o TOTAL ao lado do que sobrou. So "12 empresas"
              esconderia que ha um filtro ligado — e alguem concluiria que a
              base encolheu.
            */}
            <Typography className={classes.contagem}>
              {busca
                ? `${filtradas.length} de ${records.length} empresas`
                : `${records.length} empresas`}
            </Typography>
          </div>
          <CompaniesManagerGrid
            records={filtradas}
            onSelect={handleSelect}
            buscando={busca.trim().length > 0}
            onAlternarPausa={setEmpresaParaPausa}
            onEntrarComEdicao={setEmpresaParaEdicao}
            onRedefinirSenha={setEmpresaParaSenha}
          />
        </Grid>
      </Grid>
      <ConfirmationModal
        title={
          empresaParaPausa?.status === false
            ? `Reativar ${empresaParaPausa?.name || "empresa"}?`
            : `Pausar ${empresaParaPausa?.name || "empresa"}?`
        }
        open={Boolean(empresaParaPausa)}
        onClose={() => setEmpresaParaPausa(null)}
        onConfirm={alternarPausa}
      >
        {empresaParaPausa?.status === false
          ? "Os usuários desta empresa voltam a conseguir entrar no CRM."
          : "Ninguém desta empresa vai conseguir entrar no CRM, e quem estiver com o painel aberto sai na hora. As mensagens dos clientes continuam chegando, e o agente de IA e as integrações continuam funcionando."}
      </ConfirmationModal>
      <ConfirmationModal
        title={`Entrar em ${empresaParaEdicao?.name || "empresa"} com edição?`}
        open={Boolean(empresaParaEdicao)}
        onClose={() => setEmpresaParaEdicao(null)}
        onConfirm={() => {
          const alvo = empresaParaEdicao;
          setEmpresaParaEdicao(null);
          if (alvo) entrarNaEmpresa(alvo, { edicao: true }).catch(toastError);
        }}
      >
        Você vai agir dentro do CRM do cliente como o usuário admin dele: o que for
        enviado, aceito ou alterado fica no nome desse usuário. A entrada fica
        registrada no log com o seu usuário. Dura até 4 horas ou até você clicar em
        Voltar.
      </ConfirmationModal>
      <ConfirmationModal
        title={`Redefinir a senha de ${empresaParaSenha?.name || "empresa"}?`}
        open={Boolean(empresaParaSenha)}
        onClose={() => setEmpresaParaSenha(null)}
        onConfirm={redefinirSenha}
      >
        O admin desta empresa ganha uma senha temporária, que aparece na próxima
        tela para você enviar a ele. A senha atual deixa de funcionar, quem estiver
        logado com esse usuário sai, e no próximo login ele precisa criar uma senha
        nova.
      </ConfirmationModal>
      <Dialog open={Boolean(senhaGerada)} maxWidth="xs" fullWidth disableBackdropClick>
        <DialogTitle>Senha temporária gerada</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="textSecondary" style={{ marginBottom: 12 }}>
            Envie ao cliente. Ela aparece só agora — depois de fechar, não dá para ver de
            novo (gere outra se precisar).
          </Typography>
          <Typography variant="body2">
            Empresa: <strong>{senhaGerada?.empresa}</strong>
          </Typography>
          <Typography variant="body2">
            Login: <strong>{senhaGerada?.email}</strong>
          </Typography>
          <Typography variant="h6" style={{ fontFamily: "monospace", margin: "12px 0" }}>
            {senhaGerada?.senha}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={async () => {
              const ok = await copiarTexto(
                `Login: ${senhaGerada?.email}\nSenha temporária: ${senhaGerada?.senha}\nNo primeiro acesso você vai criar uma senha nova.`
              );
              if (ok !== false) toast.success("Copiado.");
            }}
          >
            Copiar
          </Button>
          <Button variant="contained" color="primary" onClick={() => setSenhaGerada(null)}>
            Fechar
          </Button>
        </DialogActions>
      </Dialog>
      <ConfirmationModal
        title={i18n.t("settings.company.confirmModal.title")}
        open={showConfirmDialog}
        onClose={() => setShowConfirmDialog(false)}
        onConfirm={() => handleDelete()}
      >
        {i18n.t("settings.company.confirmModal.message")}
      </ConfirmationModal>
    </Paper>
  );
}
