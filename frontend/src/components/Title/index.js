import React from "react";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

const useStyles = makeStyles((theme) => ({
	wrapper: {
		minWidth: 0,
	},
	title: {
		fontWeight: 700,
		fontSize: "1.375rem",
		letterSpacing: "-0.02em",
		lineHeight: 1.15,
		color: theme.palette.type === "light" ? "#1A1A1A" : "#F3F3F3",
	},
	subtitle: {
		marginTop: 3,
		fontSize: "0.8125rem",
		lineHeight: 1.3,
		color: theme.palette.type === "light" ? "#6B6B6B" : "#A5A5A5",
	},
}));

// O acento roxo fica reservado para as ações. O título é tinta, não destaque —
// senão o roxo aparece em tudo e deixa de destacar qualquer coisa.
export default function Title({ children, subtitle }) {
	const classes = useStyles();

	return (
		<div className={classes.wrapper}>
			<Typography component="h1" className={classes.title}>
				{children}
			</Typography>
			{subtitle && (
				<Typography component="p" className={classes.subtitle}>
					{subtitle}
				</Typography>
			)}
		</div>
	);
}
