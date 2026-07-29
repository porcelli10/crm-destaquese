import React from "react";
import { useTheme } from "@material-ui/core/styles";

import logoLight from "../../assets/destaque-se-logo.png";
import logoDark from "../../assets/destaque-se-logo-dark.png";
import mark from "../../assets/destaque-se-mark.png";

/**
 * Marca Destaque-se.
 *
 * Três arquivos, derivados de `brands/atendimento_destaque_se-logo.png`:
 *
 * - `destaque-se-logo.png`      fundo claro — a palavra "estaque-se", que no
 *                               original é BRANCA (62% dos pixels opacos),
 *                               foi convertida para tinta. Sem isso ela
 *                               desaparece na barra branca e no card do login.
 * - `destaque-se-logo-dark.png` fundo escuro — o original, só redimensionado.
 * - `destaque-se-mark.png`      só o "D", para a sidebar recolhida.
 *
 * Os três foram reduzidos de 4000x2000 (876 KB) e recortados na borda do
 * conteúdo — o original tinha muita área transparente, o que faria a logo
 * renderizar pequena dentro de uma caixa grande.
 *
 * Para trocar por arte nova: substitua estes arquivos mantendo os nomes. A
 * variante clara precisa ter o texto escuro, senão o problema volta.
 *
 * `size` é a ALTURA em pixels — a largura acompanha a proporção.
 */
const Wordmark = ({ compact = false, size = 26, className }) => {
	const theme = useTheme();
	const src = compact ? mark : theme.palette.type === "dark" ? logoDark : logoLight;

	return (
		<img
			src={src}
			alt="Destaque-se"
			className={className}
			// inline-block para que <center> e text-align continuem centralizando;
			// com display:block eles não teriam efeito.
			style={{ height: size, width: "auto", display: "inline-block", userSelect: "none" }}
		/>
	);
};

export default Wordmark;
