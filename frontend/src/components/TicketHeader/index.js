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
		[theme.breakpoints.down("sm")]: {
			flexWrap: "wrap"
		}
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
