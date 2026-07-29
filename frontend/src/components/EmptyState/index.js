import React from "react";
import Typography from "@material-ui/core/Typography";
import TableCell from "@material-ui/core/TableCell";
import TableRow from "@material-ui/core/TableRow";
import InboxOutlinedIcon from "@material-ui/icons/InboxOutlined";
import { makeStyles } from "@material-ui/core/styles";

const useStyles = makeStyles((theme) => ({
	root: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		textAlign: "center",
		padding: theme.spacing(7, 3),
		gap: theme.spacing(0.5),
	},
	// Ícone de linha, do mesmo conjunto da sidebar. Emoji renderiza diferente em
	// cada sistema, não aceita cor nem tamanho e destoa de um produto B2B.
	icon: {
		display: "flex",
		marginBottom: theme.spacing(1.5),
		color: theme.palette.type === "light" ? "#B9B3A8" : "#5A5A6A",
		"& .MuiSvgIcon-root": {
			fontSize: 40,
		},
	},
	title: {
		fontWeight: 700,
		fontSize: "0.9375rem",
		letterSpacing: "-0.01em",
		color: theme.palette.type === "light" ? "#1A1A1A" : "#F3F3F3",
	},
	description: {
		fontSize: "0.8125rem",
		maxWidth: 360,
		lineHeight: 1.5,
		color: theme.palette.type === "light" ? "#6B6B6B" : "#A5A5A5",
	},
	action: {
		marginTop: theme.spacing(2),
	},
	cell: {
		borderBottom: "none",
	},
}));

/**
 * Tela vazia é convite para agir, não aviso de erro. Diga o que não existe
 * ainda e qual é o próximo passo — nunca só "nenhum registro encontrado".
 *
 * `icon` recebe um elemento de ícone MUI outlined, ex.: <ContactsOutlinedIcon />.
 * Passe `colSpan` para usar dentro de um <TableBody>; sem ele, renderiza solto.
 */
const EmptyState = ({ icon, title, description, action, colSpan }) => {
	const classes = useStyles();

	const content = (
		<div className={classes.root}>
			<span className={classes.icon} aria-hidden="true">
				{icon || <InboxOutlinedIcon />}
			</span>
			<Typography className={classes.title}>{title}</Typography>
			{description && (
				<Typography className={classes.description}>{description}</Typography>
			)}
			{action && <div className={classes.action}>{action}</div>}
		</div>
	);

	if (colSpan) {
		return (
			<TableRow>
				<TableCell colSpan={colSpan} className={classes.cell}>
					{content}
				</TableCell>
			</TableRow>
		);
	}

	return content;
};

export default EmptyState;
