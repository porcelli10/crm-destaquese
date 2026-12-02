import React, { useContext, useState } from "react";
import { useHistory } from "react-router-dom";

import { makeStyles, createTheme, ThemeProvider } from "@material-ui/core/styles";
import { IconButton } from "@material-ui/core";
import { MoreVert, Replay, Search } from "@material-ui/icons";

import { i18n } from "../../translate/i18n";
import api from "../../services/api";
import TicketOptionsMenu from "../TicketOptionsMenu";
import TicketCloseModal from "../TicketCloseModal";
import TicketStageSelect from "../TicketStageSelect";
import TicketValueButton from "../TicketValueButton";
import ButtonWithSpinner from "../ButtonWithSpinner";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import { TicketsContext } from "../../context/Tickets/TicketsContext";
import CheckCircleIcon from '@material-ui/icons/CheckCircle';
import UndoRoundedIcon from '@material-ui/icons/UndoRounded';
import Tooltip from '@material-ui/core/Tooltip';
import { green } from '@material-ui/core/colors';
import useEscolhaDeAtendente from "../../hooks/useEscolhaDeAtendente";


const useStyles = makeStyles(theme => ({
	actionButtons: {
		marginRight: 6,
		flex: "none",
		alignSelf: "center",
		marginLeft: "auto",
		"& > *": {
			margin: theme.spacing(0.5),
		},
		// No celular os botões descem para uma segunda linha do cabeçalho;
		// a margem padrão deixava essa linha com quase 60px.
		// Os seis botões (buscar, situação, valor, devolver, finalizar, ⋮)
		// passavam de 390px com `flex: none`, e o ⋮ ficava cortado na borda.
		// Na linha própria eles dividem a largura.
		[theme.breakpoints.down("xs")]: {
			flex: "1 1 100%",
			minWidth: 0,
			marginTop: -6,
			marginRight: 0,
			padding: "0 4px",
			display: "flex",
			alignItems: "center",
			justifyContent: "space-between",
			"& > *": {
				margin: 0,
			},
			// 48px por ícone (quatro deles) deixavam 77px para a etapa do
			// funil, que aparecia como "5..". Com 8px de respiro o toque
			// continua confortável (40px) e a etapa ganha o espaço.
			"& .MuiIconButton-root": {
				padding: 8,
			},
		},
	},
}));

const TicketActionButtonsCustom = ({ ticket, onBuscar, buscaAberta }) => {
	const classes = useStyles();
	const history = useHistory();
	const [anchorEl, setAnchorEl] = useState(null);
	const [loading, setLoading] = useState(false);
	const [closeModalOpen, setCloseModalOpen] = useState(false);
	const ticketOptionsMenuOpen = Boolean(anchorEl);
	const { user } = useContext(AuthContext);
	const { setCurrentTicket } = useContext(TicketsContext);
	const { pedirAtendente, seletor: seletorDeAtendente } = useEscolhaDeAtendente();

	// Aceitar um PENDENTE pergunta quem vai atender quando a empresa ligou
	// "Escolher o atendente ao aceitar" (loja de um computador só). Reabrir um
	// encerrado não pergunta: o pedido é sobre o aceite.
	const aceitar = async e => {
		const atendenteId = await pedirAtendente();
		if (!atendenteId) return;
		await handleUpdateTicketStatus(e, "open", atendenteId);
	};

	const customTheme = createTheme({
		palette: {
		  	primary: green,
		}
	});

	const handleOpenTicketOptionsMenu = e => {
		setAnchorEl(e.currentTarget);
	};

	const handleCloseTicketOptionsMenu = e => {
		setAnchorEl(null);
	};

	// `motivo` só existe no caminho de finalizar, e vem do modal. Devolve se deu
	// certo para quem chamou decidir o que fazer — é isso que mantém o modal
	// aberto quando o backend recusa (motivo obrigatório, por exemplo) em vez de
	// fechá-lo e deixar o atendente sem saber que o atendimento continua aberto.
	const handleUpdateTicketStatus = async (e, status, userId, motivo = null) => {
		setLoading(true);
		try {
			await api.put(`/tickets/${ticket.id}`, {
				status: status,
				userId: userId || null,
				useIntegration: status === "closed" ? false : ticket.useIntegration,
				promptId: status === "closed" ? false : ticket.promptId,
				integrationId: status === "closed" ? false : ticket.integrationId,
				// A saudação configurada só faz sentido ACEITANDO, e o servidor
				// já a limita à transição pending -> open: reabrir um
				// atendimento encerrado passa por aqui com status "open" e não
				// é uma apresentação — o cliente já conhece quem o atendeu.
				...(status === "open" ? { enviarSaudacao: true } : {}),
				...(motivo || {})
			});

			setLoading(false);
			if (status === "open") {
				// Mesmo objeto que o botão Aceitar do card monta: os dois abrem a
				// conversa e mandam a lista para Atendendo pelo mesmo sinal.
				setCurrentTicket({ ...ticket, status: "open", code: "#open" });
			} else {
				setCurrentTicket({ id: null, code: null })
				history.push("/tickets");
			}
			return true;
		} catch (err) {
			setLoading(false);
			toastError(err);
			return false;
		}
	};

	const handleConfirmClose = async motivo => {
		const deuCerto = await handleUpdateTicketStatus(
			null,
			"closed",
			user?.id,
			motivo
		);
		if (deuCerto) setCloseModalOpen(false);
	};

	return (
		<div className={classes.actionButtons}>
			{/* Fora dos ramos de status de propósito: a etapa do funil é uma
			    propriedade do lead, não do atendimento. Some junto com o
			    atendimento fechado seria perder a informação bem na hora de
			    conferir onde o negócio parou. */}
			{onBuscar && (
					<Tooltip title="Buscar na conversa">
						<IconButton
							aria-label="Buscar na conversa"
							aria-pressed={Boolean(buscaAberta)}
							color={buscaAberta ? "primary" : "default"}
							onClick={onBuscar}
						>
							<Search />
						</IconButton>
					</Tooltip>
				)}
				<TicketStageSelect ticket={ticket} />
				{/* O valor do negócio fica ao lado da etapa: quem combina o preço na
				    conversa lança ali, sem ir ao Kanban. */}
				<TicketValueButton ticket={ticket} />
			{ticket.status === "closed" && (
				<ButtonWithSpinner
					loading={loading}
					startIcon={<Replay />}
					size="small"
					onClick={e => handleUpdateTicketStatus(e, "open", user?.id)}
				>
					{i18n.t("messagesList.header.buttons.reopen")}
				</ButtonWithSpinner>
			)}
			{ticket.status === "open" && (
				<>
					<Tooltip title={i18n.t("messagesList.header.buttons.return")}>
						<IconButton aria-label="Devolver para a fila" onClick={e => handleUpdateTicketStatus(e, "pending", null)}>
							<UndoRoundedIcon />
						</IconButton>
					</Tooltip>
					<ThemeProvider theme={customTheme}>
						<Tooltip title={i18n.t("messagesList.header.buttons.resolve")}>
							<IconButton aria-label="Resolver atendimento" onClick={() => setCloseModalOpen(true)} color="primary">
								<CheckCircleIcon />
							</IconButton>
						</Tooltip>
					</ThemeProvider>
					{/* <ButtonWithSpinner
						loading={loading}
						startIcon={<Replay />}
						size="small"
						onClick={e => handleUpdateTicketStatus(e, "pending", null)}
					>
						{i18n.t("messagesList.header.buttons.return")}
					</ButtonWithSpinner>
					<ButtonWithSpinner
						loading={loading}
						size="small"
						variant="contained"
						color="primary"
						onClick={e => handleUpdateTicketStatus(e, "closed", user?.id)}
					>
						{i18n.t("messagesList.header.buttons.resolve")}
					</ButtonWithSpinner> */}
				</>
			)}
			{/*
			  * O ⋮ fica FORA dos ramos de status. Ele morava dentro do
			  * `status === "open"`, e com isso o menu inteiro — exportar a
			  * conversa em PDF, gerar O.S., excluir — não existia em
			  * Resolvidos nem em FixIA. Medido em 2026-08-19: das 30.586
			  * conversas das empresas ativas, **28.377 estão fechadas** e 392
			  * pendentes; o menu alcançava 1.817, ou 6% delas — e o caso mais
			  * provável de alguém querer o PDF é justamente o atendimento já
			  * concluído.
			  *
			  * Os itens que dependem do status são escondidos DENTRO do menu,
			  * não pelo botão que o abre: assim cada item decide por si, e
			  * acrescentar um novo não obriga a mexer aqui.
			  */}
			<IconButton aria-label="Mais ações do atendimento" onClick={handleOpenTicketOptionsMenu}>
				<MoreVert />
			</IconButton>
			<TicketOptionsMenu
				ticket={ticket}
				anchorEl={anchorEl}
				menuOpen={ticketOptionsMenuOpen}
				handleClose={handleCloseTicketOptionsMenu}
			/>
			{/* Fora dos ramos de status: o modal precisa continuar montado enquanto
			    a requisição corre, e o ticket muda de status justamente aí. */}
			<TicketCloseModal
				open={closeModalOpen}
				loading={loading}
				onClose={() => setCloseModalOpen(false)}
				onConfirm={handleConfirmClose}
				ticketId={ticket.id}
			/>
			{seletorDeAtendente}
			{ticket.status === "pending" && !ticket.isGroup && (
				<ButtonWithSpinner
					loading={loading}
					size="small"
					variant="contained"
					color="primary"
					onClick={aceitar}
				>
					{i18n.t("messagesList.header.buttons.accept")}
				</ButtonWithSpinner>
			)}
		</div>
	);
};

export default TicketActionButtonsCustom;
