import React, { useState, useEffect, useContext, useRef } from "react";

import * as Yup from "yup";
import { Formik, Form, Field } from "formik";
import { toast } from "react-toastify";
import { useHistory } from "react-router-dom";

import { makeStyles } from "@material-ui/core/styles";
import { green } from "@material-ui/core/colors";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import CircularProgress from "@material-ui/core/CircularProgress";

import { i18n } from "../../translate/i18n";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { FormControl, Grid, IconButton } from "@material-ui/core";
import Autocomplete from "@material-ui/lab/Autocomplete";
import moment from "moment"
import { AuthContext } from "../../context/Auth/AuthContext";
import { isArray, capitalize } from "lodash";
import DeleteOutline from "@material-ui/icons/DeleteOutline";
import AttachFile from "@material-ui/icons/AttachFile";
import { head } from "lodash";
import ConfirmationModal from "../ConfirmationModal";
import MessageVariablesPicker from "../MessageVariablesPicker";
import TemplatePicker, { carregarTemplates } from "../TemplatePicker";
import TemplateVariables from "../TemplateVariables";
import ToggleButton from "@material-ui/lab/ToggleButton";
import ToggleButtonGroup from "@material-ui/lab/ToggleButtonGroup";
import Typography from "@material-ui/core/Typography";
import {
	previaComVariaveis,
	variaveisEmBranco,
} from "../../helpers/variaveisDoTemplate";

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
}));

const ScheduleSchema = Yup.object().shape({
	body: Yup.string()
		.min(5, "Mensagem muito curta")
		.required("Obrigatório"),
	contactId: Yup.number().required("Obrigatório"),
	sendAt: Yup.string().required("Obrigatório")
});

// Por template o texto não é digitado: o que sai é o modelo aprovado.
const ScheduleSchemaTemplate = Yup.object().shape({
	contactId: Yup.number().required("Obrigatório"),
	sendAt: Yup.string().required("Obrigatório")
});

// `ticketId` + `contactName`: agendamento feito de dentro de uma conversa. O
// contato fica travado (nada de Autocomplete) e o envio sai pela conexão do
// próprio ticket, registrando a mensagem no histórico do atendimento.
// `whatsappId`: a conexão do atendimento. Com ela, o seletor de template mostra
// só os modelos aprovados NAQUELE número.
const ScheduleModal = ({ open, onClose, scheduleId, contactId, contactName, ticketId, whatsappId, initialBody, cleanContact, reload }) => {
	const classes = useStyles();
	const history = useHistory();
	const { user } = useContext(AuthContext);

	const initialState = {
		body: "",
		contactId: "",
		sendAt: moment().add(1, 'hour').format('YYYY-MM-DDTHH:mm'),
		sentAt: ""
	};

	const initialContact = {
		id: "",
		name: ""
	}

	const [schedule, setSchedule] = useState(initialState);
	const [currentContact, setCurrentContact] = useState(initialContact);
	const [contacts, setContacts] = useState([initialContact]);
	const [attachment, setAttachment] = useState(null);
	const attachmentFile = useRef(null);
	const [confirmationOpen, setConfirmationOpen] = useState(false);
	const messageInputRef = useRef();
	// "texto" ou "template". Mensagem agendada costuma sair com a janela de 24h
	// já fechada, e aí a Meta só aceita template.
	const [tipo, setTipo] = useState("texto");
	const [templateEscolhido, setTemplateEscolhido] = useState({ name: "", language: "", template: null });
	const [valoresTemplate, setValoresTemplate] = useState({});

	useEffect(() => {
		if (contactId && contacts.length) {
			const contact = contacts.find(c => c.id === contactId);
			if (contact) {
				setCurrentContact(contact);
			}
		}
	}, [contactId, contacts]);

	useEffect(() => {
		const { companyId } = user;
		if (open) {
			try {
				(async () => {
					// Vindo de uma conversa o contato já está definido — não vale
					// carregar a agenda inteira só para preencher um campo travado.
					if (!ticketId) {
						const { data: contactList } = await api.get('/contacts/list', { params: { companyId: companyId } });
						let customList = contactList.map((c) => ({ id: c.id, name: c.name }));
						if (isArray(customList)) {
							setContacts([{ id: "", name: "" }, ...customList]);
						}
					}
					if (contactId) {
						setSchedule(prevState => {
							return { ...prevState, contactId }
						});
					}
					if (ticketId) {
						setSchedule(prevState => {
							return { ...prevState, ticketId }
						});
					}
					if (initialBody && !scheduleId) {
						setSchedule(prevState => {
							return { ...prevState, body: initialBody }
						});
					}

					if (!scheduleId) return;

					const { data } = await api.get(`/schedules/${scheduleId}`);
					setSchedule(prevState => {
						return { ...prevState, ...data, sendAt: moment(data.sendAt).format('YYYY-MM-DDTHH:mm') };
					});
					setCurrentContact(data.contact);
					if (data.templateName) {
						setTipo("template");
						let valores = {};
						try {
							valores = data.templateVariables ? JSON.parse(data.templateVariables) : {};
						} catch (e) {
							valores = {};
						}
						setValoresTemplate(valores);
						setTemplateEscolhido({ name: data.templateName, language: data.templateLanguage, template: null });
						// O modelo inteiro (para desenhar as variáveis) vem da lista da Meta.
						try {
							const lista = await carregarTemplates(whatsappId);
							const achado =
								lista.find(t => t.name === data.templateName && t.language === data.templateLanguage) ||
								lista.find(t => t.name === data.templateName);
							if (achado) {
								setTemplateEscolhido({ name: achado.name, language: achado.language, template: achado.modelo });
							}
						} catch (e) {
							// sem a lista, o agendamento continua editável pelo nome
						}
					}
				})()
			} catch (err) {
				toastError(err);
			}
		}
	}, [scheduleId, contactId, ticketId, whatsappId, initialBody, open, user]);

	const handleClose = () => {
		onClose();
		setAttachment(null);
		setSchedule(initialState);
		setTipo("texto");
		setTemplateEscolhido({ name: "", language: "", template: null });
		setValoresTemplate({});
	};

	const handleAttachmentFile = (e) => {
		const file = head(e.target.files);
		if (file) {
			setAttachment(file);
		}
	};

	const handleSaveSchedule = async values => {
		let scheduleData = { ...values, userId: user.id, templateName: "" };
		if (tipo === "template") {
			if (!templateEscolhido.name) {
				toast.error("Escolha o template.");
				return;
			}
			const faltando = variaveisEmBranco(templateEscolhido.template, valoresTemplate);
			if (faltando.length) {
				toast.error(`Preencha a variável {{${faltando[0].indice}}} do template.`);
				return;
			}
			scheduleData = {
				...scheduleData,
				// O texto guardado é só a prévia, para a lista e o calendário.
				body:
					previaComVariaveis(templateEscolhido.template, valoresTemplate) ||
					`Template: ${templateEscolhido.name}`,
				templateName: templateEscolhido.name,
				templateLanguage: templateEscolhido.language || "pt_BR",
				templateVariables: valoresTemplate,
			};
		}
		try {
			if (scheduleId) {
				await api.put(`/schedules/${scheduleId}`, scheduleData);
				if (attachment != null && tipo === "texto") {
					const formData = new FormData();
					formData.append("file", attachment);
					await api.post(
						`/schedules/${scheduleId}/media-upload`,
						formData
					);
				}
			} else {
				const { data } = await api.post("/schedules", scheduleData);
				if (attachment != null && tipo === "texto") {
					const formData = new FormData();
					formData.append("file", attachment);
					await api.post(`/schedules/${data.id}/media-upload`, formData);
				}
			}
			toast.success(i18n.t("scheduleModal.success"));
			if (typeof reload == 'function') {
				reload();
			}
			if (contactId) {
				if (typeof cleanContact === 'function') {
					cleanContact();
					history.push('/schedules');
				}
			}
		} catch (err) {
			toastError(err);
		}
		setCurrentContact(initialContact);
		setSchedule(initialState);
		handleClose();
	};
	const handleClickMsgVar = async (msgVar, setValueFunc) => {
		const el = messageInputRef.current;
		const firstHalfText = el.value.substring(0, el.selectionStart);
		const secondHalfText = el.value.substring(el.selectionEnd);
		const newCursorPos = el.selectionStart + msgVar.length;

		setValueFunc("body", `${firstHalfText}${msgVar}${secondHalfText}`);

		await new Promise(r => setTimeout(r, 100));
		messageInputRef.current.setSelectionRange(newCursorPos, newCursorPos);
	};

	const deleteMedia = async () => {
		if (attachment) {
			setAttachment(null);
			attachmentFile.current.value = null;
		}

		if (schedule.mediaPath) {
			await api.delete(`/schedules/${schedule.id}/media-upload`);
			setSchedule((prev) => ({
				...prev,
				mediaPath: null,
			}));
			toast.success(i18n.t("scheduleModal.toasts.deleted"));
			if (typeof reload == "function") {
				console.log(reload);
				console.log("1");
				reload();
			}
		}
	};

	return (
		<div className={classes.root}>
			<ConfirmationModal
				title={i18n.t("scheduleModal.confirmationModal.deleteTitle")}
				open={confirmationOpen}
				onClose={() => setConfirmationOpen(false)}
				onConfirm={deleteMedia}
			>
				{i18n.t("scheduleModal.confirmationModal.deleteMessage")}
			</ConfirmationModal>
			<Dialog
				open={open}
				onClose={handleClose}
				maxWidth="xs"
				fullWidth
				scroll="paper"
			>
				<DialogTitle id="form-dialog-title">
					{schedule.status === 'ERRO'
						? 'Erro de Envio'
						: !schedule.status
							? 'Agendar mensagem'
							: `Mensagem ${capitalize(schedule.status)}`}
				</DialogTitle>
				<div style={{ display: "none" }}>
					<input
						type="file"
						accept=".png,.jpg,.jpeg"
						ref={attachmentFile}
						onChange={(e) => handleAttachmentFile(e)}
					/>
				</div>
				<Formik
					initialValues={schedule}
					enableReinitialize={true}
					validationSchema={tipo === "template" ? ScheduleSchemaTemplate : ScheduleSchema}
					onSubmit={(values, actions) => {
						setTimeout(() => {
							handleSaveSchedule(values);
							actions.setSubmitting(false);
						}, 400);
					}}
				>
					{({ touched, errors, isSubmitting, values, setFieldValue }) => (
						<Form>
							<DialogContent dividers>
								<div className={classes.multFieldLine}>
									{ticketId ? (
										<TextField
											label="Contato"
											value={contactName || currentContact.name || ""}
											variant="outlined"
											fullWidth
											disabled
											InputLabelProps={{ shrink: true }}
										/>
									) : (
									<FormControl
										variant="outlined"
										fullWidth
									>
										<Autocomplete
											fullWidth
											value={currentContact}
											options={contacts}
											onChange={(e, contact) => {
												const contactId = contact ? contact.id : '';
												setSchedule({ ...schedule, contactId });
												setCurrentContact(contact ? contact : initialContact);
											}}
											getOptionLabel={(option) => option.name}
											getOptionSelected={(option, value) => {
												return value.id === option.id
											}}
											renderInput={(params) => <TextField {...params} variant="outlined" placeholder="Contato" />}
										/>
									</FormControl>
									)}
								</div>
								<br />
								<ToggleButtonGroup
									exclusive
									size="small"
									value={tipo}
									onChange={(e, valor) => valor && setTipo(valor)}
									aria-label="Tipo da mensagem"
								>
									<ToggleButton value="texto">Texto</ToggleButton>
									<ToggleButton value="template">Template</ToggleButton>
								</ToggleButtonGroup>
								<br />
								{tipo === "template" ? (
									<>
										<Typography variant="caption" color="textSecondary" component="p" style={{ marginTop: 8 }}>
											Fora da janela de 24h a Meta só entrega template. Nas variáveis dá para usar
											os dados do contato, como {"{{firstName}}"} ou {"{{name}}"}.
										</Typography>
										<TemplatePicker
											whatsappId={whatsappId}
											freeSolo={false}
											value={templateEscolhido.name}
											language={templateEscolhido.language}
											onChange={({ name, language, template }) => {
												setTemplateEscolhido({ name: name || "", language: language || "", template: template || null });
												// O {{2}} de um modelo raramente é o {{2}} de outro.
												setValoresTemplate({});
											}}
										/>
										{templateEscolhido.template && (
											<TemplateVariables
												template={templateEscolhido.template}
												valores={valoresTemplate}
												onChange={setValoresTemplate}
											/>
										)}
									</>
								) : (
									<>
								<div className={classes.multFieldLine}>
									<Field
										as={TextField}
										rows={9}
										multiline={true}
										label={i18n.t("scheduleModal.form.body")}
										name="body"
										inputRef={messageInputRef}
										error={touched.body && Boolean(errors.body)}
										helperText={touched.body && errors.body}
										variant="outlined"
										margin="dense"
										fullWidth
									/>
								</div>
								<Grid item>
									<MessageVariablesPicker
										disabled={isSubmitting}
										onClick={value => handleClickMsgVar(value, setFieldValue)}
									/>
								</Grid>
									</>
								)}
								<br />
								<div className={classes.multFieldLine}>
									<Field
										as={TextField}
										label={i18n.t("scheduleModal.form.sendAt")}
										type="datetime-local"
										name="sendAt"
										InputLabelProps={{
											shrink: true,
										}}
										error={touched.sendAt && Boolean(errors.sendAt)}
										helperText={touched.sendAt && errors.sendAt}
										variant="outlined"
										fullWidth
									/>
								</div>
								{tipo === "texto" && (schedule.mediaPath || attachment) && (
									<Grid xs={12} item>
										<Button startIcon={<AttachFile />}>
											{attachment ? attachment.name : schedule.mediaName}
										</Button>
										<IconButton aria-label="Excluir"
											onClick={() => setConfirmationOpen(true)}
											color="secondary"
										>
											<DeleteOutline color="secondary" />
										</IconButton>
									</Grid>
								)}
							</DialogContent>
							<DialogActions>
								{tipo === "texto" && !attachment && !schedule.mediaPath && (
									<Button
										color="primary"
										onClick={() => attachmentFile.current.click()}
										disabled={isSubmitting}
										variant="outlined"
									>
										{i18n.t("quickMessages.buttons.attach")}
									</Button>
								)}
								<Button
									onClick={handleClose}
									color="secondary"
									disabled={isSubmitting}
									variant="outlined"
								>
									{i18n.t("scheduleModal.buttons.cancel")}
								</Button>
								{(schedule.sentAt === null || schedule.sentAt === "") && (
									<Button
										type="submit"
										color="primary"
										disabled={isSubmitting}
										variant="contained"
										className={classes.btnWrapper}
									>
										{scheduleId
											? `${i18n.t("scheduleModal.buttons.okEdit")}`
											: `${i18n.t("scheduleModal.buttons.okAdd")}`}
										{isSubmitting && (
											<CircularProgress
												size={24}
												className={classes.buttonProgress}
											/>
										)}
									</Button>
								)}
							</DialogActions>
						</Form>
					)}
				</Formik>
			</Dialog>
		</div>
	);
};

export default ScheduleModal;