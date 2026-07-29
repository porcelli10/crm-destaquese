import React from "react";
import { makeStyles } from "@material-ui/core/styles";
import tagTones from "../../helpers/tagTones";

const useStyles = makeStyles(() => ({
	tag: {
		display: "inline-flex",
		alignItems: "center",
		maxWidth: "100%",
		padding: "2px 8px",
		borderRadius: 5,
		fontSize: "0.7rem",
		fontWeight: 600,
		lineHeight: 1.5,
		letterSpacing: "0.01em",
		whiteSpace: "nowrap",
		overflow: "hidden",
		textOverflow: "ellipsis",
		borderWidth: 1,
		borderStyle: "solid",
		boxSizing: "border-box",
	},
}));

/**
 * Etiqueta monocromática: fundo e texto são a MESMA cor em tonalidades
 * diferentes — fundo claro, escrita escura. Uma tag laranja fica laranja claro
 * com escrita laranja escura.
 *
 * Os dois tons saem de `helpers/tagTones`, que trabalha em HSL para preservar
 * o matiz e escurece a escrita até atingir 4,5:1 de contraste. Testado nos 24
 * matizes da roda de cores: pior caso 4,53:1.
 *
 * Substitui o esquema anterior de cor cheia com texto branco — que, numa tag
 * amarela, dava branco sobre amarelo.
 */
const Tag = ({ color, children, title, className, style }) => {
	const classes = useStyles();
	const tones = tagTones(color);

	return (
		<span
			className={[classes.tag, className].filter(Boolean).join(" ")}
			title={title || (typeof children === "string" ? children : undefined)}
			style={{
				backgroundColor: tones.background,
				color: tones.text,
				borderColor: tones.border,
				...style,
			}}
		>
			{children}
		</span>
	);
};

export default Tag;
