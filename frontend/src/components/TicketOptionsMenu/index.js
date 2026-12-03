import React, { useContext, useEffect, useRef, useState } from "react";
import LigarAgoraButton from "../LigarAgoraButton";
import { useHistory } from "react-router-dom";

import MenuItem from "@material-ui/core/MenuItem";
import Menu from "@material-ui/core/Menu";

import { i18n } from "../../translate/i18n";
import api from "../../services/api";
import ConfirmationModal from "../ConfirmationModal";
import TransferTicketModalCustom from "../TransferTicketModalCustom";
import { toast } from "react-toastify";
import toastError from "../../errors/toastError";
import { Can } from "../Can";
import { AuthContext } from "../../context/Auth/AuthContext";

import ScheduleModal from "../ScheduleModal";
import ServiceOrderModal from "../ServiceOrderModal";
import DeliveryModal from "../DeliveryModal";
import ExportarConversaModal from "../ExportarConversaModal";
import ChargeModal from "../ChargeModal";
import TaskModal from "../TaskModal";
import TicketParticipantsModal from "../TicketParticipantsModal";
import useParticipantes from "../../hooks/useParticipantes";

const TicketOptionsMenu = ({ ticket, menuOpen, handleClose, anchorEl }) => {
	const [confirmationOpen, setConfirmationOpen] = useState(false);
	const [reiniciarOpen, setReiniciarOpen] = useState(false);
	const [reiniciando, setReiniciando] = useState(false);
	const [transferTicketModalOpen, setTransferTicketModalOpen] = useState(false);
	const [exportarPdfOpen, setExportarPdfOpen] = useState(false);
	const isMounted = useRef(true);
	const { user } = useContext(AuthContext);
	const history = useHistory();

	const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
	const [contactId, setContactId] = useState(null);
	const [serviceOrderModalOpen, setServiceOrderModalOpen] = useState(false);
	const [entregaOpen, setEntregaOpen] = useState(false);
	const [cobrarOpen, setCobrarOpen] = useState(false);
	const [tarefaOpen, setTarefaOpen] = useState(false);
	// Participantes do atendimento (2026-12-04): o técnico chamado pelo vendedor.
	const [participantesOpen, setParticipantesOpen] = useState(false);
	const participantes = useParticipantes(ticket?.id);
	const [avisandoLigacao, setAvisandoLigacao] = useState(false);

	/*
	 * Manda o número deste atendimento para o celular, pelo ntfy.
	 *
	 * O erro vai para a TELA, e não para o log: quem clicou vai ficar
	 * olhando o aparelho esperando a notificação. Um erro engolido faria a
	 * pessoa concluir que o celular é que está com problema.
	 */
	const handleAvisarLigacao = async () => {
		setAvisandoLigacao(true);
		try {
			const { data } = await api.post(`/tickets/${ticket.id}/ntfy`);
			toast.success(`Número enviado para o celular: ${data.numero}`);
			handleClose();
		} catch (err) {
			toastError(err);
		} finally {
			setAvisandoLigacao(false);
		}
	};

	useEffect(() => {
		return () => {
			isMounted.current = false;
		};
	}, []);

	const handleDeleteTicket = async () => {
		try {
			await api.delete(`/tickets/${ticket.id}`);
		} catch (err) {
			toastError(err);
		}
	};

	/*
	 * "Testar como cliente novo": o dono da loja testa a IA pelo próprio
	 * número, que já tem ticket e histórico — a saudação da fila não sai e o
	 * agente continua a conversa antiga. O backend zera o agente de IA e apaga
	 * os atendimentos do contato; a próxima mensagem entra como lead novo.
	 * Sai da conversa porque o ticket deixa de existir.
	 */
	const handleReiniciarTeste = async () => {
		setReiniciando(true);
		try {
			const { data } = await api.post(`/tickets/${ticket.id}/reiniciar-teste`);
			toast.success(
				data.agenteZerado
					? "Pronto: histórico zerado no CRM e no agente de IA. Mande uma mensagem nova para testar."
					: "Histórico zerado no CRM (esta empresa não tem agente de IA ligado)."
			);
			setReiniciarOpen(false);
			history.push("/tickets");
		} catch (err) {
			toastError(err);
		} finally {
			setReiniciando(false);
		}
	};

	const handleOpenConfirmationModal = e => {
		setConfirmationOpen(true);
		handleClose();
	};

	const handleOpenTransferModal = e => {
		setTransferTicketModalOpen(true);
		handleClose();
	};

	/*
	 * Devolve o atendimento à lista como não lido e SAI da conversa.
	 *
	 * Sair não é enfeite: abrir a conversa zera o contador (o `GET /messages`
	 * chama o `SetTicketMessagesAsRead`). Ficando aqui, a próxima carga da
	 * conversa desfaria a marcação e o botão pareceria não ter funcionado.
	 * É também o que o WhatsApp faz.
	 */
	const handleMarcarComoNaoLido = async () => {
		try {
			await api.post(`/tickets/${ticket.id}/unread`);
			handleClose();
			history.push("/tickets");
		} catch (err) {
			toastError(err);
		}
	};

	/*
	 * "Marcar como lida": li e não preciso responder agora. Zera o contador
	 * e desliga o relógio que faria o atendimento voltar a não lido sozinho.
	 */
	const handleMarcarComoLida = async () => {
		try {
			await api.post(`/tickets/${ticket.id}/read`);
			handleClose();
			toast.success("Marcada como lida.");
		} catch (err) {
			toastError(err);
		}
	};

	const handleOpenExportarPdf = () => {
		setExportarPdfOpen(true);
		handleClose();
	};

	const handleCloseTransferTicketModal = () => {
		if (isMounted.current) {
			setTransferTicketModalOpen(false);
		}
	};

	const handleOpenScheduleModal = () => {
		handleClose();
		setContactId(ticket.contact.id);
		setScheduleModalOpen(true);
	}

	const handleCloseScheduleModal = () => {
		setScheduleModalOpen(false);
		setContactId(null);
	}

	const handleOpenServiceOrderModal = () => {
		handleClose();
		setServiceOrderModalOpen(true);
	}

	const handleOpenCobrar = () => {
		handleClose();
		setCobrarOpen(true);
	};

	return (
		<>
			<Menu
				id="menu-appbar"
				anchorEl={anchorEl}
				getContentAnchorEl={null}
				anchorOrigin={{
					vertical: "bottom",
					horizontal: "right",
				}}
				keepMounted
				transformOrigin={{
					vertical: "top",
					horizontal: "right",
				}}
				open={menuOpen}
				onClose={handleClose}
			>
				{/*
				  * Agendar e transferir falam de um atendimento que ainda está
				  * acontecendo: agendar dispara uma mensagem no futuro e
				  * transferir decide quem atende AGORA. Num atendimento
				  * encerrado os dois só produziriam confusão — quem quer
				  * retomar reabre primeiro.
				  */}
				{ticket.status !== "closed" && (
					<MenuItem onClick={handleOpenScheduleModal}>
						{i18n.t("ticketOptionsMenu.schedule")}
					</MenuItem>
				)}
				{ticket.status !== "closed" && (
					<MenuItem onClick={handleOpenTransferModal}>
						{i18n.t("ticketOptionsMenu.transfer")}
					</MenuItem>
				)}
				{/*
				  * Marcar como não lida é um lembrete de "volto nisso": só faz
				  * sentido em atendimento que ainda está aberto. Num encerrado,
				  * o contador não devolve nada para ninguém tratar.
				  */}
				{ticket.status !== "closed" && (
					<MenuItem onClick={handleMarcarComoNaoLido}>
						{i18n.t("ticketOptionsMenu.markAsUnread")}
					</MenuItem>
				)}
				{/* Com o contador aceso, ou com o cliente falando por último
				    (caso em que o atendimento voltaria sozinho a não lido). */}
				{ticket.status !== "closed" &&
					(ticket.lastMessageFromMe === false || ticket.unreadMessages > 0) && (
					<MenuItem onClick={handleMarcarComoLida}>
						Marcar como lida
					</MenuItem>
				)}
				{/*
				  * Exportar o PDF vale em qualquer situação, e é justamente no
				  * atendimento encerrado que ele é mais procurado.
				  */}
				{/*
				  * Participantes: o item aparece com a opção ligada na empresa, ou
				  * quando já há participantes (desligar não tira ninguém — só não
				  * deixa adicionar).
				  */}
				{(participantes.ativo || participantes.participantes.length > 0) && (
					<MenuItem
						onClick={() => {
							setParticipantesOpen(true);
							handleClose();
						}}
					>
						Participantes
						{participantes.participantes.length > 0
							? ` (${participantes.participantes.length})`
							: ""}
					</MenuItem>
				)}
				<MenuItem onClick={handleOpenExportarPdf}>
					{i18n.t("ticketOptionsMenu.exportPdf")}
				</MenuItem>
				<MenuItem onClick={handleOpenServiceOrderModal}>
					Gerar ordem de serviço
				</MenuItem>
				{/*
				  * Entrega ou busca com motoboy amarrada a esta conversa: é por
				  * ela que o cliente recebe o link de acompanhamento, e dela sai
				  * a localização que o cliente mandou, para virar o destino.
				  */}
				<MenuItem
					onClick={() => {
						setEntregaOpen(true);
						handleClose();
					}}
				>
					Entrega ou busca com motoboy
				</MenuItem>
				{/*
				  * A tarefa nasce amarrada a este atendimento: aparece no card do
				  * Kanban e ao lado da conversa, e o responsável recebe o aviso na
				  * hora marcada. Vale em qualquer situação — "ligar de novo em
				  * 30 dias" é justamente para o atendimento que fechou.
				  */}
				<MenuItem
					onClick={() => {
						setTarefaOpen(true);
						handleClose();
					}}
				>
					Nova tarefa
				</MenuItem>
				{/*
				  * Cobrar vale em QUALQUER situação, inclusive no encerrado: a
				  * dívida não some quando o atendimento fecha, e é justamente
				  * na conversa antiga que alguém vai atrás do valor em aberto.
				  * Mesma régua do exportar PDF.
				  *
				  * E é aqui que a cobrança costuma nascer — no meio da conversa
				  * em que o valor foi combinado. Obrigar a ir ao Caixa criar o
				  * lançamento antes faria a mensagem sair pelo WhatsApp pessoal
				  * e nunca chegar ao Caixa.
				  */}
				<MenuItem onClick={handleOpenCobrar}>Cobrar cliente</MenuItem>
				{/*
				  * Vale em qualquer situação, como exportar e cobrar: o número do
				  * cliente continua sendo o número dele depois de encerrado, e ligar
				  * para um atendimento fechado é caso comum (retorno, pós-venda).
				  */}
				<MenuItem onClick={handleAvisarLigacao} disabled={avisandoLigacao}>
					Enviar número para o celular
				</MenuItem>
				<LigarAgoraButton
					variante="menu"
					ticketId={ticket.id}
					onDone={(ok) => ok && handleClose()}
				/>
				{/*
				  * Só admin, como o Deletar: apaga histórico. Não é para o
				  * cliente de verdade — é para o dono da loja testar a IA pelo
				  * próprio número como se fosse um lead novo.
				  */}
				<Can
					role={user.profile}
					perform="ticket-options:deleteTicket"
					yes={() => (
						<MenuItem
							onClick={() => {
								setReiniciarOpen(true);
								handleClose();
							}}
						>
							Testar como cliente novo
						</MenuItem>
					)}
				/>
				<Can
					role={user.profile}
					perform="ticket-options:deleteTicket"
					yes={() => (
						<MenuItem onClick={handleOpenConfirmationModal}>
							{i18n.t("ticketOptionsMenu.delete")}
						</MenuItem>
					)}
				/>
			</Menu>
			<ConfirmationModal
				title={`${i18n.t("ticketOptionsMenu.confirmationModal.title")}${
					ticket.id
				} ${i18n.t("ticketOptionsMenu.confirmationModal.titleFrom")} ${
					ticket.contact.name
				}?`}
				open={confirmationOpen}
				onClose={setConfirmationOpen}
				onConfirm={handleDeleteTicket}
			>
				{i18n.t("ticketOptionsMenu.confirmationModal.message")}
			</ConfirmationModal>
			<ConfirmationModal
				title={`Testar como cliente novo: ${ticket.contact.name}?`}
				open={reiniciarOpen}
				onClose={setReiniciarOpen}
				onConfirm={handleReiniciarTeste}
			>
				{reiniciando
					? "Zerando…"
					: "Apaga TODO o histórico deste número no CRM e na memória do agente de IA. " +
					  "A próxima mensagem dele entra como um cliente novo (com a saudação inicial). " +
					  "Use só para testes com o seu próprio número — não dá para desfazer."}
			</ConfirmationModal>
			<TransferTicketModalCustom
				modalOpen={transferTicketModalOpen}
				onClose={handleCloseTransferTicketModal}
				ticketid={ticket.id}
			/>
			<ExportarConversaModal
				open={exportarPdfOpen}
				onClose={() => setExportarPdfOpen(false)}
				ticketId={ticket.id}
			/>
			<ScheduleModal
				open={scheduleModalOpen}
				onClose={handleCloseScheduleModal}
				aria-labelledby="form-dialog-title"
				contactId={contactId}
				contactName={ticket.contact?.name}
				ticketId={ticket.id}
				whatsappId={ticket.whatsappId}
			/>
			{/*
			  * O contato do ticket vai pré-selecionado: quem abriu o menu já
			  * está falando com ele, e obrigar a procurá-lo de novo num campo
			  * de busca seria trabalho para nada.
			  */}
			<ChargeModal
				open={cobrarOpen}
				onClose={() => setCobrarOpen(false)}
				contact={ticket.contact}
			/>
			<TicketParticipantsModal
				open={participantesOpen}
				onClose={() => setParticipantesOpen(false)}
				ticket={ticket}
				ativo={participantes.ativo}
				participantes={participantes.participantes}
				onMudou={participantes.recarregar}
			/>
			<TaskModal
				open={tarefaOpen}
				onClose={() => setTarefaOpen(false)}
				ticket={ticket}
			/>
			<DeliveryModal
				open={entregaOpen}
				ticket={ticket}
				onClose={() => setEntregaOpen(false)}
				onSalvo={(e) => toast.success(`Entrega nº ${e.numero} criada. Acompanhe e despache em Loja › Entregas.`)}
			/>
			<ServiceOrderModal
				open={serviceOrderModalOpen}
				onClose={() => setServiceOrderModalOpen(false)}
				initialData={{
					ticketId: ticket.id,
					contactId: ticket.contact?.id,
					customerName: ticket.contact?.name || "",
					customerPhone: ticket.contact?.number || "",
				}}
			/>
		</>
	);
};

export default TicketOptionsMenu;