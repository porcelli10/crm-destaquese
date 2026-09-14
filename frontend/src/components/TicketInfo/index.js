import React from "react";

import { Avatar, CardHeader } from "@material-ui/core";
import { makeStyles } from "@material-ui/core/styles";

import { i18n } from "../../translate/i18n";
import UserAvatar from "../UserAvatar";
import IconeDoCanal from "../IconeDoCanal";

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
	// O canal vai colado ao nome, e não num canto do cabeçalho: é do contato
	// que se pergunta "por onde ele escreveu?".
	titulo: {
		display: "inline-flex",
		alignItems: "center",
		gap: 6,
		minWidth: 0,
		maxWidth: "100%",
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
					<IconeDoCanal canal={ticket.whatsapp?.channel} tamanho={16} />
					<span className={classes.nome}>{`${contactName} #${ticket.id}`}</span>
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
