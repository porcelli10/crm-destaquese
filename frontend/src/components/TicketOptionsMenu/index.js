import React, { useContext, useEffect, useRef, useState } from "react";

import MenuItem from "@material-ui/core/MenuItem";
import Menu from "@material-ui/core/Menu";

import { i18n } from "../../translate/i18n";
import api from "../../services/api";
import ConfirmationModal from "../ConfirmationModal";
import TransferTicketModalCustom from "../TransferTicketModalCustom";
import toastError from "../../errors/toastError";
import { Can } from "../Can";
import { AuthContext } from "../../context/Auth/AuthContext";

import ScheduleModal from "../ScheduleModal";
import ServiceOrderModal from "../ServiceOrderModal";
import ExportarConversaModal from "../ExportarConversaModal";

const TicketOptionsMenu = ({ ticket, menuOpen, handleClose, anchorEl }) => {
	const [confirmationOpen, setConfirmationOpen] = useState(false);
	const [transferTicketModalOpen, setTransferTicketModalOpen] = useState(false);
	const [exportarPdfOpen, setExportarPdfOpen] = useState(false);
	const isMounted = useRef(true);
	const { user } = useContext(AuthContext);

	const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
	const [contactId, setContactId] = useState(null);
	const [serviceOrderModalOpen, setServiceOrderModalOpen] = useState(false);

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

	const handleOpenConfirmationModal = e => {
		setConfirmationOpen(true);
		handleClose();
	};

	const handleOpenTransferModal = e => {
		setTransferTicketModalOpen(true);
		handleClose();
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
				  * Exportar o PDF vale em qualquer situação, e é justamente no
				  * atendimento encerrado que ele é mais procurado.
				  */}
				<MenuItem onClick={handleOpenExportarPdf}>
					{i18n.t("ticketOptionsMenu.exportPdf")}
				</MenuItem>
				<MenuItem onClick={handleOpenServiceOrderModal}>
					Gerar ordem de serviço
				</MenuItem>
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