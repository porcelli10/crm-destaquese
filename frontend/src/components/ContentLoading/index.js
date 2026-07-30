import React from "react";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";

const useStyles = makeStyles((theme) => ({
	root: {
		flex: 1,
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		width: "100%",
		height: "100%",
		minHeight: 320,
		padding: theme.spacing(4),
		boxSizing: "border-box",
	},
}));

/**
 * Espera pela tela que está sendo carregada, DENTRO da área de conteúdo.
 *
 * Diferente do `BackdropLoading`, não cobre nada: a barra superior e o menu
 * continuam à vista, e só o miolo mostra que algo está a caminho. É o que a
 * troca de tela precisa — trocar de aba não deveria fazer a interface inteira
 * desaparecer e voltar.
 */
const ContentLoading = () => {
	const classes = useStyles();

	return (
		<div className={classes.root} role="status" aria-live="polite">
			<CircularProgress
				color="primary"
				size={34}
				aria-label="Carregando a tela"
			/>
		</div>
	);
};

export default ContentLoading;
