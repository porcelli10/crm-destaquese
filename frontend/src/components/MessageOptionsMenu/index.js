import React, { useState, useContext } from "react";

import MenuItem from "@material-ui/core/MenuItem";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import Divider from "@material-ui/core/Divider";
import { makeStyles } from "@material-ui/core/styles";

import { i18n } from "../../translate/i18n";
import api from "../../services/api";
import { Menu } from "@material-ui/core";
import { ReplyMessageContext } from "../../context/ReplyingMessage/ReplyingMessageContext";
import toastError from "../../errors/toastError";
import ForwardMessageModal from "../ForwardMessageModal";
import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { toast } from "react-toastify";

// O WhatsApp só aceita editar até 15 min depois do envio (o servidor confere).
const PRAZO_EDICAO_MS = 15 * 60 * 1000;
// A assinatura do painel (`*Nome:*` + quebra) não entra no campo de edição;
// o servidor a recoloca.
const ASSINATURA = /^\*[^*\n]+:\*\n/;

/**
 * Os emojis de reação rápida.
 *
 * São os seis que o próprio WhatsApp oferece no toque longo, e não uma escolha
 * nossa: quem usa o app reconhece a fileira e não precisa procurar. Um seletor
 * de emoji completo aqui seria uma biblioteca a mais no bundle para um gesto
 * que, no atendimento, quase sempre é "ok" ou "obrigado".
 */
const RAPIDOS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

const useStyles = makeStyles((theme) => ({
  fileira: {
    display: "flex",
    gap: 2,
    padding: theme.spacing(0.5, 1),
  },
  emoji: {
    fontSize: 20,
    lineHeight: 1,
    padding: 6,
  },
  /* O que já está escolhido fica marcado — é o que diz que clicar de novo tira. */
  escolhido: {
    backgroundColor: theme.palette.superficie3,
  },
}));

const MessageOptionsMenu = ({ message, menuOpen, handleClose, anchorEl, canal }) => {
	const classes = useStyles();
	const { setReplyingMessage } = useContext(ReplyMessageContext);
	const [enviando, setEnviando] = useState(false);

	const hanldeReplyMessage = () => {
		setReplyingMessage(message);
		handleClose();
	};

	/*
	 * A NOSSA reação nesta mensagem, se houver. É ela que decide se o clique
	 * põe ou tira — a do cliente não se mexe daqui.
	 */
	const minhaReacao = (message?.reactions || []).find(r => r.fromMe);

	const reagir = async emoji => {
		if (enviando) return;
		setEnviando(true);

		try {
			/*
			 * Clicar no emoji que já está escolhido TIRA a reação, e é o
			 * comportamento do WhatsApp. Vazio é como a Meta modela o "tirar" —
			 * o mesmo formato que chega pelo webhook, então não há um segundo
			 * verbo a inventar.
			 */
			const escolha = minhaReacao?.emoji === emoji ? "" : emoji;

			await api.post(`/messages/${message.id}/reaction`, { emoji: escolha });

			/*
			 * A tela NÃO é atualizada aqui: quem atualiza é o socket, com o
			 * estado final vindo do servidor. Pintar o selo no clique mostraria
			 * a reação antes de a Meta aceitar — e se ela recusasse (a janela de
			 * 24h é o caso comum), o atendente ficaria acreditando que reagiu.
			 */
			handleClose();
		} catch (err) {
			toastError(err);
		} finally {
			setEnviando(false);
		}
	};

	/*
	 * Só mensagem do canal oficial pode ser reagida — `Messages.id` guarda o
	 * wamid ali. Histórico importado e outros canais têm id sintético, e a Meta
	 * recusaria: é a mesma conferência que o servidor faz, feita aqui para não
	 * oferecer um botão que sempre falha. Só na empresa 9 são 426 mil mensagens
	 * importadas.
	 */
	const podeReagir = String(message?.id || "").startsWith("wamid.");

	/*
	 * A mensagem é guardada no estado do modal, e não lida do `message` da
	 * prop: o menu fecha ao abrir o modal, e um clique em outra mensagem
	 * trocaria o que vai ser encaminhado com o modal aberto.
	 */
	const [encaminhando, setEncaminhando] = useState(null);
	const podeEncaminhar =
		!!message && !message.isDeleted && message.mediaType !== "media_placeholder";

	const abrirEncaminhar = () => {
		setEncaminhando(message);
		handleClose();
	};

	/*
	 * Apagar e editar (2026-11-18): só no canal uazapi, que é WhatsApp Web e
	 * permite. A API oficial da Meta não tem isso, e ali a opção só daria erro.
	 */
	const daLoja = canal === "uazapi" && !!message?.fromMe && !message?.isDeleted;
	const podeApagar = daLoja;
	const podeEditar =
		daLoja &&
		message?.mediaType === "conversation" &&
		Date.now() - new Date(message?.createdAt).getTime() < PRAZO_EDICAO_MS;

	const [editando, setEditando] = useState(null);
	const [textoNovo, setTextoNovo] = useState("");
	const [apagando, setApagando] = useState(null);
	const [salvando, setSalvando] = useState(false);

	const abrirEditar = () => {
		setEditando(message);
		setTextoNovo(String(message?.body || "").replace(ASSINATURA, ""));
		handleClose();
	};
	const abrirApagar = () => {
		setApagando(message);
		handleClose();
	};

	const salvarEdicao = async () => {
		if (!textoNovo.trim() || salvando) return;
		setSalvando(true);
		try {
			await api.put(`/messages/${editando.id}`, { body: textoNovo });
			toast.success("Mensagem editada no WhatsApp do cliente.");
			setEditando(null);
		} catch (err) {
			toastError(err);
		} finally {
			setSalvando(false);
		}
	};

	const confirmarApagar = async () => {
		if (salvando) return;
		setSalvando(true);
		try {
			await api.delete(`/messages/${apagando.id}`);
			toast.success("Mensagem apagada para todos.");
			setApagando(null);
		} catch (err) {
			toastError(err);
		} finally {
			setSalvando(false);
		}
	};

	return (
		<>
			<Menu
				anchorEl={anchorEl}
				getContentAnchorEl={null}
				anchorOrigin={{
					vertical: "bottom",
					horizontal: "right",
				}}
				transformOrigin={{
					vertical: "top",
					horizontal: "right",
				}}
				open={menuOpen}
				onClose={handleClose}
			>
				{podeReagir && (
					<div className={classes.fileira}>
						{RAPIDOS.map(emoji => (
							<Tooltip
								key={emoji}
								title={
									minhaReacao?.emoji === emoji
										? "Tirar a reação"
										: `Reagir com ${emoji}`
								}
								arrow
							>
								<span>
									<IconButton
										size="small"
										disabled={enviando}
										aria-label={
											minhaReacao?.emoji === emoji
												? "Tirar a reação"
												: `Reagir com ${emoji}`
										}
										className={`${classes.emoji} ${
											minhaReacao?.emoji === emoji ? classes.escolhido : ""
										}`}
										onClick={() => reagir(emoji)}
									>
										{emoji}
									</IconButton>
								</span>
							</Tooltip>
						))}
					</div>
				)}
				{podeReagir && <Divider />}
				{/*
				  "Deletar" saiu em 2026-09-24: a API oficial da Meta não apaga
				  mensagem enviada, e todas as conexões são oficiais — a opção só
				  dava erro. Em Coexistência, apagar para todos é pelo celular, e o
				  CRM já marca a mensagem como apagada quando o aviso chega.
				*/}
				<MenuItem onClick={hanldeReplyMessage}>
					{i18n.t("messageOptionsMenu.reply")}
				</MenuItem>
				{podeEncaminhar && (
					<MenuItem onClick={abrirEncaminhar}>Encaminhar</MenuItem>
				)}
				{podeEditar && <MenuItem onClick={abrirEditar}>Editar</MenuItem>}
				{podeApagar && (
					<MenuItem onClick={abrirApagar}>Apagar para todos</MenuItem>
				)}
			</Menu>
			<Dialog open={!!editando} onClose={() => !salvando && setEditando(null)} maxWidth="sm" fullWidth>
				<DialogTitle>Editar mensagem</DialogTitle>
				<DialogContent>
					<TextField
						value={textoNovo}
						onChange={(e) => setTextoNovo(e.target.value)}
						variant="outlined"
						fullWidth
						multiline
						minRows={3}
						autoFocus
					/>
					<Typography variant="caption" color="textSecondary">
						O cliente vê a mensagem com a marca "Editada". O WhatsApp só permite editar até 15 minutos depois do envio.
					</Typography>
				</DialogContent>
				<DialogActions>
					<Button onClick={() => setEditando(null)} disabled={salvando}>Cancelar</Button>
					<Button onClick={salvarEdicao} color="primary" variant="contained" disabled={salvando || !textoNovo.trim()}>
						Salvar
					</Button>
				</DialogActions>
			</Dialog>
			<Dialog open={!!apagando} onClose={() => !salvando && setApagando(null)} maxWidth="xs" fullWidth>
				<DialogTitle>Apagar para todos?</DialogTitle>
				<DialogContent>
					<Typography variant="body2">
						A mensagem some do WhatsApp do cliente e fica como "mensagem apagada". Não dá para desfazer.
					</Typography>
				</DialogContent>
				<DialogActions>
					<Button onClick={() => setApagando(null)} disabled={salvando}>Cancelar</Button>
					<Button onClick={confirmarApagar} color="secondary" variant="contained" disabled={salvando}>
						Apagar
					</Button>
				</DialogActions>
			</Dialog>
			<ForwardMessageModal
				open={!!encaminhando}
				message={encaminhando}
				onClose={() => setEncaminhando(null)}
			/>
		</>
	);
};

export default MessageOptionsMenu;
