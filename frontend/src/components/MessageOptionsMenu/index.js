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

const MessageOptionsMenu = ({ message, menuOpen, handleClose, anchorEl }) => {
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
			</Menu>
			<ForwardMessageModal
				open={!!encaminhando}
				message={encaminhando}
				onClose={() => setEncaminhando(null)}
			/>
		</>
	);
};

export default MessageOptionsMenu;
