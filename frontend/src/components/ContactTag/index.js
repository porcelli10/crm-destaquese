import React from "react";
import Tag from "../Tag";

/**
 * Tag de contato exibida no ticket. A aparência vive em `components/Tag`, para
 * que etiqueta de contato, de fila e de conexão sejam a mesma coisa na tela.
 *
 * Antes saía daqui `color: "#FFF"` fixo sobre a cor escolhida pelo usuário —
 * uma tag clara ficava com texto branco em fundo claro.
 */
const ContactTag = ({ tag }) => (
	<Tag color={tag.color} style={{ marginRight: 5, marginTop: 2 }}>
		{tag.name}
	</Tag>
);

export default ContactTag;
