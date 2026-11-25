import React, { useState, useEffect, useContext, useRef } from "react";

import * as Yup from "yup";
import { Formik, Form, Field } from "formik";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import { green } from "@material-ui/core/colors";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import CircularProgress from "@material-ui/core/CircularProgress";
import Select from "@material-ui/core/Select";
import InputLabel from "@material-ui/core/InputLabel";
import MenuItem from "@material-ui/core/MenuItem";
import FormControl from "@material-ui/core/FormControl";
import Typography from "@material-ui/core/Typography";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import PhotoCameraOutlinedIcon from "@material-ui/icons/PhotoCameraOutlined";

import { i18n } from "../../translate/i18n";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import QueueSelect from "../QueueSelect";
import { AuthContext } from "../../context/Auth/AuthContext";
import { Can } from "../Can";
import useWhatsApps from "../../hooks/useWhatsApps";
import useTelefonia from "../../hooks/useTelefonia";
import UserAvatar from "../UserAvatar";
import redimensionarImagem from "../../helpers/redimensionarImagem";

const useStyles = makeStyles(theme => ({
	root: {
		display: "flex",
		flexWrap: "wrap",
	},
	multFieldLine: {
		display: "flex",
		"& > *:not(:last-child)": {
			marginRight: theme.spacing(1),
		},
	},

	btnWrapper: {
		position: "relative",
	},

	buttonProgress: {
		color: green[500],
		position: "absolute",
		top: "50%",
		left: "50%",
		marginTop: -12,
		marginLeft: -12,
	},
	formControl: {
		margin: theme.spacing(1),
		minWidth: 120,
	},
	avatarLinha: {
		display: "flex",
		alignItems: "center",
		gap: theme.spacing(2),
		paddingBottom: theme.spacing(2),
		marginBottom: theme.spacing(1),
		borderBottom: `1px solid ${theme.palette.borda}`,
	},
	avatarAcoes: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		minWidth: 0,
	},
	avatarTitulo: {
		fontWeight: 600,
		color: theme.palette.tinta,
	},
	avatarAjuda: {
		color: theme.palette.tintaSuave,
	},
	avatarBotoes: {
		display: "flex",
		alignItems: "center",
		gap: theme.spacing(1),
		marginTop: theme.spacing(1),
	},
	avatarProgresso: {
		color: theme.palette.primary.main,
	},
}));

const UserSchema = Yup.object().shape({
	name: Yup.string()
		.min(2, i18n.t("userModal.formErrors.name.short"))
		.max(50, i18n.t("userModal.formErrors.name.long"))
		.required(i18n.t("userModal.formErrors.name.required")),
	password: Yup.string().min(5, i18n.t("userModal.formErrors.password.short")).max(50, i18n.t("userModal.formErrors.password.long")),
	email: Yup.string().email(i18n.t("userModal.formErrors.email.invalid")).required(i18n.t("userModal.formErrors.email.required")),
});

const UserModal = ({ open, onClose, userId }) => {
	const classes = useStyles();

	const initialState = {
		name: "",
		email: "",
		password: "",
		profile: "user",
		allTicket: "desabled",
		// "" = usa o % padrão da empresa. O campo é controlado, e um null vindo
		// do servidor faria o React reclamar de input sem valor.
		commissionRate: "",
		// Comissão do TÉCNICO na O.S.: "" = usa o padrão da empresa.
		technicianCommissionRate: "",
		technicianCommissionBase: "",
		// Idem: "" = usa o texto padrão da empresa.
		acceptGreeting: "",
		// "" = sem ramal/celular para ligar pelo CRM.
		voipPhone: "",
		// Perfil "user" que vê os atendimentos da empresa inteira, como o admin.
		verTodasConversas: false
	};

	const { user: loggedInUser } = useContext(AuthContext);
	// Se a empresa liga pelo CRM — decide se o campo de celular aparece.
	const telefonia = useTelefonia();

	const [user, setUser] = useState(initialState);
	const [selectedQueueIds, setSelectedQueueIds] = useState([]);
	const [whatsappId, setWhatsappId] = useState(false);
	const { loading, whatsApps } = useWhatsApps();
	const [savingAvatar, setSavingAvatar] = useState(false);
	const fileInputRef = useRef(null);

	useEffect(() => {
		const fetchUser = async () => {
			if (!userId) return;
			try {
				const { data } = await api.get(`/users/${userId}`);
				setUser(prevState => {
					return {
						...prevState,
						...data,
						commissionRate: data.commissionRate === null || data.commissionRate === undefined ? "" : String(data.commissionRate),
						technicianCommissionRate: data.technicianCommissionRate === null || data.technicianCommissionRate === undefined ? "" : String(data.technicianCommissionRate),
						technicianCommissionBase: data.technicianCommissionBase || "",
						acceptGreeting: data.acceptGreeting || "",
						voipPhone: data.voipPhone || "",
						verTodasConversas: data.verTodasConversas === true
					};
				});
				const userQueueIds = data.queues?.map(queue => queue.id);
				setSelectedQueueIds(userQueueIds);
				setWhatsappId(data.whatsappId ? data.whatsappId : '');
			} catch (err) {
				toastError(err);
			}
		};

		fetchUser();
	}, [userId, open]);

	/**
	 * A foto sobe SEPARADA do resto do formulário, num POST próprio, e não junto
	 * do "Salvar". São duas coisas com tempos diferentes: o formulário é texto e
	 * salva num piscar, a foto é upload. Amarrando as duas, quem só quis
	 * corrigir o e-mail esperaria o upload, e quem só quis trocar a foto teria de
	 * passar pela validação do formulário inteiro.
	 *
	 * O efeito prático: a foto já vale assim que aparece na prévia. Não há
	 * "salvar" pendente para ela.
	 */
	const handleAvatarChange = async e => {
		const file = e.target.files?.[0];
		// Limpa o input ANTES de qualquer await: sem isso, escolher o mesmo
		// arquivo duas vezes seguidas não dispara o onChange e a tela parece
		// travada depois de um erro.
		e.target.value = "";
		if (!file) return;

		setSavingAvatar(true);
		try {
			// O navegador é quem reduz — a imagem do backend não tem `sharp`.
			// Ver helpers/redimensionarImagem.
			const reduzida = await redimensionarImagem(file);

			const formData = new FormData();
			formData.append("file", reduzida, "avatar.jpg");

			const { data } = await api.post(`/users/${userId}/avatar`, formData);
			setUser(prevState => ({ ...prevState, profilePicUrl: data.profilePicUrl }));
			toast.success(i18n.t("userModal.avatar.saved"));
		} catch (err) {
			if (err?.message === "ERR_IMAGE_INVALID") {
				// HEIC do iPhone é o caso comum: extensão de imagem que o
				// navegador não decodifica. O toastError genérico diria
				// "erro desconhecido" e a pessoa tentaria o mesmo arquivo de novo.
				toast.error(i18n.t("userModal.avatar.invalid"));
			} else {
				toastError(err);
			}
		}
		setSavingAvatar(false);
	};

	const handleRemoveAvatar = async () => {
		setSavingAvatar(true);
		try {
			await api.delete(`/users/${userId}/avatar`);
			setUser(prevState => ({ ...prevState, profilePicUrl: null }));
		} catch (err) {
			toastError(err);
		}
		setSavingAvatar(false);
	};

	const handleClose = () => {
		onClose();
		setUser(initialState);
	};

	const handleSaveUser = async values => {
		const userData = { ...values, whatsappId, queueIds: selectedQueueIds, allTicket: values.allTicket };
		try {
			if (userId) {
				await api.put(`/users/${userId}`, userData);
			} else {
				await api.post("/users", userData);
			}
			toast.success(i18n.t("userModal.success"));
		} catch (err) {
			toastError(err);
		}
		handleClose();
	};

	return (
		<div className={classes.root}>
			<Dialog
				open={open}
				onClose={handleClose}
				maxWidth="xs"
				fullWidth
				scroll="paper"
			>
				<DialogTitle id="form-dialog-title">
					{userId
						? `${i18n.t("userModal.title.edit")}`
						: `${i18n.t("userModal.title.add")}`}
				</DialogTitle>
				<Formik
					initialValues={user}
					enableReinitialize={true}
					validationSchema={UserSchema}
					onSubmit={(values, actions) => {
						setTimeout(() => {
							handleSaveUser(values);
							actions.setSubmitting(false);
						}, 400);
					}}
				>
					{({ touched, errors, isSubmitting, values }) => (
						<Form>
							<DialogContent dividers>
								{/*
								  * Só na EDIÇÃO: um usuário que ainda não existe não tem id,
								  * e a rota de upload é `/users/:userId/avatar`. Guardar o
								  * arquivo em memória para enviar depois do "Salvar" seria um
								  * segundo caminho de upload só para o cadastro — e a foto é
								  * um clique a mais logo em seguida.
								  */}
								{userId && (
									<div className={classes.avatarLinha}>
										<UserAvatar user={user} size={72} />
										<div className={classes.avatarAcoes}>
											<Typography variant="body2" className={classes.avatarTitulo}>
												{i18n.t("userModal.avatar.title")}
											</Typography>
											<Typography variant="caption" className={classes.avatarAjuda}>
												{i18n.t("userModal.avatar.help")}
											</Typography>
											<div className={classes.avatarBotoes}>
												<Button
													size="small"
													variant="outlined"
													color="primary"
													startIcon={<PhotoCameraOutlinedIcon />}
													disabled={savingAvatar}
													onClick={() => fileInputRef.current?.click()}
												>
													{user.profilePicUrl
														? i18n.t("userModal.avatar.change")
														: i18n.t("userModal.avatar.add")}
												</Button>
												{user.profilePicUrl && (
													<Button
														size="small"
														disabled={savingAvatar}
														onClick={handleRemoveAvatar}
													>
														{i18n.t("userModal.avatar.remove")}
													</Button>
												)}
												{savingAvatar && (
													<CircularProgress size={20} className={classes.avatarProgresso} />
												)}
											</div>
										</div>
										<input
											ref={fileInputRef}
											type="file"
											accept="image/png,image/jpeg,image/webp"
											hidden
											onChange={handleAvatarChange}
										/>
									</div>
								)}
								<div className={classes.multFieldLine}>
									<Field
										as={TextField}
										label={i18n.t("userModal.form.name")}
										autoFocus
										name="name"
										error={touched.name && Boolean(errors.name)}
										helperText={touched.name && errors.name}
										variant="outlined"
										margin="dense"
										fullWidth
									/>
									<Field
										as={TextField}
										label={i18n.t("userModal.form.password")}
										type="password"
										name="password"
										error={touched.password && Boolean(errors.password)}
										helperText={touched.password && errors.password}
										variant="outlined"
										margin="dense"
										fullWidth
									/>
								</div>
								<div className={classes.multFieldLine}>
									<Field
										as={TextField}
										label={i18n.t("userModal.form.email")}
										name="email"
										error={touched.email && Boolean(errors.email)}
										helperText={touched.email && errors.email}
										variant="outlined"
										margin="dense"
										fullWidth
									/>
									<FormControl
										variant="outlined"
										className={classes.formControl}
										margin="dense"
									>
										<Can
											role={loggedInUser.profile}
											perform="user-modal:editProfile"
											yes={() => (
												<>
													<InputLabel id="profile-selection-input-label">
														{i18n.t("userModal.form.profile")}
													</InputLabel>

													<Field
														as={Select}
														label={i18n.t("userModal.form.profile")}
														name="profile"
														labelId="profile-selection-label"
														id="profile-selection"
														required
													>
														<MenuItem value="admin">Admin</MenuItem>
														<MenuItem value="user">User</MenuItem>
													</Field>
												</>
											)}
										/>
									</FormControl>
								</div>
								<Can
									role={loggedInUser.profile}
									perform="user-modal:editQueues"
									yes={() => (
										<QueueSelect
											selectedQueueIds={selectedQueueIds}
											onChange={values => setSelectedQueueIds(values)}
										/>
									)}
								/>
								<Can
									role={loggedInUser.profile}
									perform="user-modal:editProfile"
									yes={() => (
										<FormControl variant="outlined" margin="dense" className={classes.maxWidth} fullWidth>
											<InputLabel>
												{i18n.t("userModal.form.whatsapp")}
											</InputLabel>
											<Field
												as={Select}
												value={whatsappId}
												onChange={(e) => setWhatsappId(e.target.value)}
												label={i18n.t("userModal.form.whatsapp")}

											>
												<MenuItem value={''}>&nbsp;</MenuItem>
												{whatsApps.map((whatsapp) => (
													<MenuItem key={whatsapp.id} value={whatsapp.id}>{whatsapp.name}</MenuItem>
												))}
											</Field>
										</FormControl>
									)}
								/>
								
								
								
								<div className={classes.divider}>
									<span className={classes.dividerText}>
										{i18n.t("userModal.labels.liberations")}
									</span>
								</div>
								
								<Can
									role={loggedInUser.profile}
									perform="user-modal:editProfile"
									yes={() => (!loading &&
										<div className={classes.textField}>
											<FormControl
												variant="outlined"
												className={classes.maxWidth}
												margin="dense"
												fullWidth
											>
												<>
													<InputLabel id="profile-selection-input-label">
														{i18n.t("userModal.form.allTicket")}
													</InputLabel>

													<Field
														as={Select}
														label={i18n.t("allTicket.form.viewTags")}
														name="allTicket"
														labelId="allTicket-selection-label"
														id="allTicket-selection"
														required
													>
														<MenuItem value="enabled">{i18n.t("userModal.form.allTicketEnabled")}</MenuItem>
														<MenuItem value="desabled">{i18n.t("userModal.form.allTicketDesabled")}</MenuItem>
													</Field>
												</>
											</FormControl>
											{/* "Ver todas as conversas": o atendente (perfil user) passa a
											    enxergar os atendimentos da empresa inteira — o "Todos" da
											    lista, o Kanban inteiro e a conversa dos colegas. Não dá
											    nenhum outro poder de admin. Admin já vê tudo, por isso o
											    campo só aparece no perfil user. */}
											{values.profile === "user" && (
												<FormControlLabel
													className={classes.maxWidth}
													control={
														<Field
															as={Switch}
															type="checkbox"
															name="verTodasConversas"
															color="primary"
														/>
													}
													label="Ver todas as conversas da empresa"
												/>
											)}
											{/* O % de comissão sobre as vendas deste atendente. Em branco
											    usa o padrão da empresa (Configurações › Opções). O % que
											    vale numa venda é FOTOGRAFADO quando ela fecha: mudar aqui
											    não reescreve o que já foi vendido. */}
											<Field
												as={TextField}
												label="Comissão sobre vendas (%)"
												name="commissionRate"
												type="number"
												variant="outlined"
												margin="dense"
												fullWidth
												inputProps={{ min: 0, max: 100, step: "0.01" }}
												helperText="Em branco usa o % padrão da empresa. Vale só para vendas fechadas daqui em diante."
												className={classes.maxWidth}
											/>
											{/* A comissão deste usuário como TÉCNICO da O.S. (é outra que a
											    do vendedor, acima). Vale quando a O.S. em que ele é o técnico
											    é concluída; o % fica gravado na O.S. naquele instante. */}
											<div style={{ display: "flex", gap: 8 }} className={classes.maxWidth}>
												<Field
													as={TextField}
													label="Comissão como técnico (%)"
													name="technicianCommissionRate"
													type="number"
													variant="outlined"
													margin="dense"
													style={{ flex: 1 }}
													inputProps={{ min: 0, max: 100, step: "0.01" }}
												/>
												<FormControl variant="outlined" margin="dense" style={{ flex: 1 }}>
													<InputLabel id="tech-base-label">Sobre</InputLabel>
													<Field
														as={Select}
														label="Sobre"
														name="technicianCommissionBase"
														labelId="tech-base-label"
														displayEmpty
													>
														<MenuItem value="">Padrão da empresa</MenuItem>
														<MenuItem value="servico">Mão de obra</MenuItem>
														<MenuItem value="total">Total da O.S.</MenuItem>
													</Field>
												</FormControl>
											</div>
											<Typography variant="caption" color="textSecondary" component="div" className={classes.maxWidth} style={{ marginBottom: 4 }}>
												Calculada quando a O.S. em que ele é o técnico é concluída. Em branco usa o padrão da empresa (tela Comissão dos técnicos).
											</Typography>
											{/* A apresentação deste atendente ao aceitar um atendimento.
											    Em branco usa o texto padrão da empresa (Configurações ›
											    Opções › SAUDAÇÃO AO ACEITAR); preenchido, vence o padrão.
											    Fica no bloco de admin porque o PUT /users/:id já exige
											    admin — o atendente comum não salva o próprio cadastro. */}
											<Field
												as={TextField}
												label="Saudação ao aceitar"
												name="acceptGreeting"
												multiline
												minRows={2}
												variant="outlined"
												margin="dense"
												fullWidth
												inputProps={{ maxLength: 500 }}
												placeholder="{{ms}} {{firstName}}! Meu nome é {{primeiroNomeAtendente}} e vou prosseguir com seu atendimento."
												helperText="Em branco usa o texto padrão da empresa. Variáveis: {{ms}}, {{firstName}}, {{name}}, {{atendente}}, {{primeiroNomeAtendente}}."
												className={classes.maxWidth}
											/>
											{/* O ramal ou celular deste atendente para o "Ligar agora": o
											    provedor de telefonia toca ESTE número primeiro e, quando ele atende,
											    chama o cliente. Em branco, o atendente não liga pelo CRM.
											    Só aparece quando a empresa liga pelo CRM (ou já há um
											    número salvo — um dado gravado não pode ficar escondido). */}
											{(telefonia.ativo || !!values.voipPhone) && (
											<Field
												as={TextField}
												label="Ramal ou celular para ligações"
												name="voipPhone"
												variant="outlined"
												margin="dense"
												fullWidth
												placeholder="1001 ou (11) 91234-5678"
												helperText="Toca primeiro quando este atendente clica em Ligar agora. Ramal (ex.: 1001) ou celular com DDD."
												className={classes.maxWidth}
											/>
											)}
										</div>

									)}
								/>
								
							</DialogContent>
							<DialogActions>
								<Button
									onClick={handleClose}
									color="secondary"
									disabled={isSubmitting}
									variant="outlined"
								>
									{i18n.t("userModal.buttons.cancel")}
								</Button>
								<Button
									type="submit"
									color="primary"
									disabled={isSubmitting}
									variant="contained"
									className={classes.btnWrapper}
								>
									{userId
										? `${i18n.t("userModal.buttons.okEdit")}`
										: `${i18n.t("userModal.buttons.okAdd")}`}
									{isSubmitting && (
										<CircularProgress
											size={24}
											className={classes.buttonProgress}
										/>
									)}
								</Button>
							</DialogActions>
						</Form>
					)}
				</Formik>
			</Dialog>
		</div>
	);
};

export default UserModal;
