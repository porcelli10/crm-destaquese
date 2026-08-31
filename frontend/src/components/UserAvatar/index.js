import React from "react";
import PropTypes from "prop-types";
import Avatar from "@material-ui/core/Avatar";
import Tooltip from "@material-ui/core/Tooltip";
import PersonOutlineIcon from "@material-ui/icons/PersonOutline";

import tagTones from "../../helpers/tagTones";

/**
 * A foto de uma pessoa — ou as iniciais dela, quando não há foto.
 *
 * Nasceu para o ATENDENTE (cabeçalho da conversa e card da lista) e serve
 * também ao contato compartilhado pelo WhatsApp (`SharedContactCard`), que não
 * tem foto nenhuma e depende exatamente do mesmo cálculo de iniciais, cor e
 * contraste.
 *
 * Implementação ÚNICA: todos pedem a mesma coisa a este componente. Duas versões divergiriam justamente no que é
 * silencioso (uma com iniciais, outra com um boneco genérico; uma respeitando
 * o modo escuro, outra não), e a divergência apareceria como "no card está de
 * um jeito e no topo de outro".
 *
 * **Nunca uma foto genérica de pessoa.** Ela faria todo mundo parecer o mesmo,
 * que é o oposto do que um avatar existe para fazer. Sem foto, as iniciais
 * identificam; sem nome nenhum (dado quebrado), aí sim um ícone neutro.
 */

// 12 matizes espalhados pela roda, a 30° um do outro. Um hash direto para
// 0-360 daria cores vizinhas indistinguíveis num avatar de 24px — dois
// colegas com laranjas quase iguais não ajudam ninguém a bater o olho.
const MATIZES = [
	"#E53935", "#D81B60", "#8E24AA", "#5E35B1",
	"#3949AB", "#1E88E5", "#00897B", "#43A047",
	"#C0CA33", "#FDD835", "#FB8C00", "#6D4C41",
];

/**
 * A cor é derivada do id, não do nome: id não muda. Derivando do nome, corrigir
 * um erro de digitação no cadastro trocaria a cor da pessoa — e a cor é
 * justamente o que se aprende a reconhecer sem ler.
 *
 * Sem id (usuário chegando por um payload parcial), cai no nome — melhor uma
 * cor que pode mudar do que todo mundo cinza.
 */
const matizDe = (user) => {
	const semente = user?.id != null ? String(user.id) : String(user?.name || "");
	let soma = 0;
	for (let i = 0; i < semente.length; i += 1) {
		soma = (soma * 31 + semente.charCodeAt(i)) % 100000;
	}
	return MATIZES[soma % MATIZES.length];
};

/**
 * Primeira letra do primeiro e do último nome. Duas letras e não três: em 24px
 * a terceira já não é legível.
 */
export const iniciaisDe = (nome) => {
	const partes = String(nome || "")
		.trim()
		.split(/\s+/)
		.filter(Boolean);

	if (partes.length === 0) return "";
	if (partes.length === 1) return partes[0].charAt(0).toUpperCase();

	return (
		partes[0].charAt(0) + partes[partes.length - 1].charAt(0)
	).toUpperCase();
};

const UserAvatar = ({ user, size, tooltip, className, style }) => {
	if (!user) return null;

	const iniciais = iniciaisDe(user.name);

	// tagTones é a MESMA regra das etiquetas do sistema: fundo claro e escrita
	// escura do mesmo matiz, com o texto escurecido em laço até 4,5:1. Reusar
	// resolve o contraste de graça e mantém o avatar falando o vocabulário
	// visual que a interface já usa — em vez de uma segunda paleta que
	// envelheceria separado.
	const tons = tagTones(matizDe(user));

	const avatar = (
		<Avatar
			className={className}
			src={user.profilePicUrl || undefined}
			alt={user.name || "Atendente"}
			style={{
				width: size,
				height: size,
				// A cor só vale quando NÃO há foto: com `src`, o fundo aparece
				// atrás de uma imagem transparente ou enquanto ela carrega.
				backgroundColor: user.profilePicUrl ? undefined : tons.background,
				color: tons.text,
				// Proporcional ao tamanho: as iniciais precisam encolher junto,
				// senão vazam do círculo nos avatares pequenos.
				fontSize: Math.round(size * 0.42),
				fontWeight: 600,
				...style,
			}}
		>
			{iniciais || <PersonOutlineIcon style={{ fontSize: Math.round(size * 0.6) }} />}
		</Avatar>
	);

	if (!tooltip) return avatar;

	// O avatar sozinho não diz de quem é — nem para o mouse, nem para o leitor
	// de tela. Mesma regra dos ícones de ação das telas de listagem.
	return <Tooltip title={tooltip}>{avatar}</Tooltip>;
};

UserAvatar.propTypes = {
	user: PropTypes.shape({
		// String também, e não por descuido: o `SharedContactCard` semeia a cor
		// com o `wa_id` do contato compartilhado, que é texto. O `matizDe` já
		// converte para string antes de somar, então o id nunca precisou ser
		// número — a restrição só faria o console gritar sem nada estar errado.
		id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
		name: PropTypes.string,
		profilePicUrl: PropTypes.string,
	}),
	size: PropTypes.number,
	tooltip: PropTypes.string,
};

UserAvatar.defaultProps = {
	size: 40,
};

export default UserAvatar;
