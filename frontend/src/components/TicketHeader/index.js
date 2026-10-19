import React from "react";

import { Card, IconButton } from "@material-ui/core";
import ArrowBackIcon from "@material-ui/icons/ArrowBack";
import { makeStyles } from "@material-ui/core/styles";
import TicketHeaderSkeleton from "../TicketHeaderSkeleton";

const useStyles = makeStyles(theme => ({
	ticketHeader: {
		display: "flex",
		backgroundColor: theme.palette.tabHeaderBackground,
		flex: "none",
		borderBottom: `1px solid ${theme.palette.divider}`,
		// Quebra em qualquer largura: quem decide a hora é o espaço que sobra
		// para o nome do contato (TicketInfo), não um breakpoint.
		flexWrap: "wrap",
	},
}));


const TicketHeader = ({ loading, children, onVoltar }) => {
	const classes = useStyles();

	return (
		<>
			{loading ? (
				<TicketHeaderSkeleton />
			) : (
				<Card square className={classes.ticketHeader}>
					{/* Só na tela de celular: volta para a lista de atendimentos. */}
					{onVoltar && (
						<IconButton
							aria-label="Voltar para a lista"
							onClick={onVoltar}
							style={{ alignSelf: "center", marginLeft: 4 }}
						>
							<ArrowBackIcon />
						</IconButton>
					)}
					{children}
				</Card>
			)}
		</>
	);
};

export default TicketHeader;
