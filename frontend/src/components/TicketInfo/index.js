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
	// O cabeçalho quebra em duas linhas abaixo de 960px (TicketHeader): o nome
	// ganha a linha inteira e os botões descem. Com `minWidth: 0` o corte com
	// reticências é do CSS, na largura que de fato sobra.
	// 220px de base: no notebook a conversa tem ~690px e os botões levam ~560,
	// e com `auto` o nome encolhia até "Clá…". Sem espaço para 220px, os botões
	// descem para a linha de baixo (o cabeçalho quebra linha, TicketHeader).
	cabecalho: {
		flex: "1 1 220px",
		minWidth: 0,
		[theme.breakpoints.down("sm")]: {
			// Abaixo de `md` a tela é a do celular, que põe a seta de voltar
			// (48px) antes do nome; os botões descem para a linha de baixo.
			flexBasis: "calc(100% - 56px)",
			padding: theme.spacing(1, 1.5, 1, 0.5),
		},
	},
	conteudo: {
		minWidth: 0,
	},
}));

// Em tela estreita o "Atribuído a" sai e fica só o nome do atendente. O nome
// do CONTATO não é mais cortado em 10 letras aqui ("5511972302..." mostrava
// metade do telefone com a linha vazia ao lado): quem corta é o CSS.
const ESTREITO = 600;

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

	const contactName = contact?.name;

	const userName = user
		? estreito
			? user.name
			: `${i18n.t("messagesList.header.assignedTo")} ${user.name}`
		: null;

	return (
		<CardHeader
			onClick={onClick}
			classes={{ root: classes.cabecalho, content: classes.conteudo }}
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
