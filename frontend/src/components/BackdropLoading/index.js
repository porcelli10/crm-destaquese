import React from "react";

import Backdrop from "@material-ui/core/Backdrop";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";

const useStyles = makeStyles(theme => ({
	backdrop: {
		zIndex: theme.zIndex.drawer + 1,
		// Fundo da aplicação, e não o preto translúcido que o Backdrop do MUI
		// usa por padrão. Este componente aparece quando ainda NÃO há nada
		// atrás dele — abertura da sessão, verificação de login. Escurecer o
		// nada não lia como "carregando", lia como tela quebrada.
		backgroundColor: theme.palette.fancyBackground,
		color: theme.palette.primary.main,
	},
}));

const BackdropLoading = () => {
	const classes = useStyles();
	return (
		<Backdrop className={classes.backdrop} open={true}>
			<CircularProgress color="inherit" />
		</Backdrop>
	);
};

export default BackdropLoading;
