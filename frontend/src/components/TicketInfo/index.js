import React from "react";

import { Avatar, CardHeader } from "@material-ui/core";
import { makeStyles } from "@material-ui/core/styles";

import { i18n } from "../../translate/i18n";
import UserAvatar from "../UserAvatar";
import JanelaDaConversaDot from "../JanelaDaConversaDot";

const useStyles = makeStyles(theme => ({
	// O atendente vem junto do nome dele, na linha de baixo: quem olha o topo
	// da conversa quer saber "de quem é este atendimento?", e a resposta é a
	// pessoa — não um enfeite solto num canto.
	atendente: {
		display: "flex",
		alignItems: "center",
		gap: 6,
		minWidth: 0,
	},
	// O nome do contato e a bolinha da janela na MESMA linha: o estado da
	// janela é a primeira coisa que decide se dá para responder, e no cabeçalho
	// ele fica à vista com a conversa rolando.
	titulo: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minWidth: 0,
	},
	nome: {
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
}));

// Em tela estreita o nome do contato divide espaço com os botões de ação do
// cabeçalho, e um nome longo empurrava tudo para fora.
const ESTREITO = 600;
const MAX_NOME = 10;

const encurtar = nome =>
	nome && nome.length > MAX_NOME ? `${nome.substring(0, MAX_NOME)}...` : nome;

const TicketInfo = ({ contact, ticket, onClick }) => {
	const classes = useStyles();
	const { user } = ticket;

	/*
	 * Derivado no render, e não guardado em estado.
	 *
	 * Era um `useEffect` com dependências `[]`: o nome do atendente era
	 * calculado UMA vez, na montagem. Como aceitar um atendimento não remonta
	 * este componente (o `Ticket` refaz o fetch e passa o ticket novo por
	 * prop), o "Atribuído a X" ficava vazio depois de aceitar — o vínculo
	 * existia no banco e a tela não mostrava, que é exatamente o sintoma de
	 * "aceitei e não vinculou".
	 */
	const estreito =
		typeof document !== "undefined" && document.body.offsetWidth < ESTREITO;

	const contactName = estreito ? encurtar(contact?.name) : contact?.name;

	const userName = user
		? estreito
			? user.name
			: `${i18n.t("messagesList.header.assignedTo")} ${user.name}`
		: null;

	return (
		<CardHeader
			onClick={onClick}
			style={{ cursor: "pointer" }}
			titleTypographyProps={{ noWrap: true }}
			subheaderTypographyProps={{ noWrap: true, component: "div" }}
			avatar={<Avatar src={contact.profilePicUrl} alt="contact_image" />}
			title={
				<span className={classes.titulo}>
					<span className={classes.nome}>{`${contactName} #${ticket.id}`}</span>
					<JanelaDaConversaDot ticket={ticket} />
				</span>
			}
			subheader={
				user && (
					<span className={classes.atendente}>
						{/* Sem tooltip: o nome está escrito ao lado. Repetir só
						    atrapalharia quem usa leitor de tela. */}
						<UserAvatar user={user} size={20} />
						<span>{userName}</span>
					</span>
				)
			}
		/>
	);
};

export default TicketInfo;
