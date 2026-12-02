import React from "react";

import { makeStyles } from "@material-ui/core/styles";

const useStyles = makeStyles(theme => ({
	MainHeaderButtonsWrapper: {
		// Encolhe até a largura do cabeçalho e quebra linha por dentro. Com
		// `flex: none` puro o grupo media o conteúdo e, no tablet, passava da
		// borda: em Contatos, Agendamentos e Listas os últimos botões ficavam
		// fora da tela, numa faixa que rolava de lado sem ninguém perceber.
		flex: "0 1 auto",
		minWidth: 0,
		maxWidth: "100%",
		marginLeft: "auto",
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		justifyContent: "flex-end",
		// `gap` no lugar da margem em cada filho: a margem antiga também empurrava
		// as bordas do grupo, desalinhando os botões em relação ao título.
		gap: theme.spacing(1),
		// `flex: none` mede o grupo pelo conteúdo, então ele nunca quebrava
		// linha: no celular os botões passavam da borda e a ação principal
		// (o "Novo" do Caixa, o "Importar" de Contatos) ficava fora da tela.
		// Abaixo de 600px o grupo ocupa a largura toda e quebra; a busca, que
		// várias telas fixam em 260px ou mais, ocupa a primeira linha inteira.
		[theme.breakpoints.down("xs")]: {
			flex: "1 1 100%",
			marginLeft: 0,
			justifyContent: "flex-start",
			"& > .MuiTextField-root, & > .MuiFormControl-root": {
				flex: "1 1 100%",
				minWidth: 0,
				width: "100%",
			},
			"& > .MuiButton-root": {
				flex: "1 1 auto",
			},
		},
	},
	// Tela com muitos filtros (O.S., 2026-11-30): o grupo ocupa o espaço que
	// sobra ao lado do título e QUEBRA linha também no computador — com
	// `flex: none` os filtros passavam da borda e os botões sumiam da tela.
	quebrar: {
		flex: "1 1 0",
		minWidth: 0,
		// No celular o grupo vai para a linha de baixo, inteiro. Sem isto esta
		// regra vencia a do celular e os filtros das O.S. viravam uma coluna
		// de 160px espremida ao lado do título.
		[theme.breakpoints.down("xs")]: {
			flex: "1 1 100%",
		},
	},
}));

const MainHeaderButtonsWrapper = ({ children, quebrar = false }) => {
	const classes = useStyles();

	return (
		<div className={`${classes.MainHeaderButtonsWrapper} ${quebrar ? classes.quebrar : ""}`}>
			{children}
		</div>
	);
};

export default MainHeaderButtonsWrapper;
