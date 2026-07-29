import React from "react";

import { makeStyles } from "@material-ui/core/styles";

const useStyles = makeStyles(theme => ({
	contactsHeader: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		// Sem o wrap, as telas com muitos botões (Contatos, Conexões) estouram a
		// largura em notebook e o botão principal sai da área visível.
		flexWrap: "wrap",
		gap: theme.spacing(1.5),
		padding: theme.spacing(0, 0.5, 2, 0.5),
	},
}));

const MainHeader = ({ children }) => {
	const classes = useStyles();

	return <div className={classes.contactsHeader}>{children}</div>;
};

export default MainHeader;
