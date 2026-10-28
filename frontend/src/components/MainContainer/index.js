import React from "react";

import { makeStyles } from "@material-ui/core/styles";
import Container from "@material-ui/core/Container";

const useStyles = makeStyles(theme => ({
	mainContainer: {
		flex: 1,
		padding: theme.spacing(2),
		height: `calc(100% - 48px)`,
		// 16px de cada lado é o respiro certo no celular; o padrão do
		// Container (24px + os 16px daqui) comia 80px de uma tela de 390.
		[theme.breakpoints.down("xs")]: {
			padding: theme.spacing(1.5, 1),
		},
	},

	contentWrapper: {
		height: "100%",
		overflowY: "hidden",
		display: "flex",
		flexDirection: "column",
	},
}));

// `maxWidth={false}` ocupa a largura toda (quadros); ausente, vale o padrão.
const MainContainer = ({ children, maxWidth }) => {
	const classes = useStyles();

	return (
		<Container className={classes.mainContainer} maxWidth={maxWidth}>
			<div className={classes.contentWrapper}>{children}</div>
		</Container>
	);
};

export default MainContainer;
