import React, { useContext } from "react";
import { Route as RouterRoute, Redirect } from "react-router-dom";

import { AuthContext } from "../context/Auth/AuthContext";
import BackdropLoading from "../components/BackdropLoading";
import { DESTINO, destinoDaRota } from "../helpers/destinoDaRota";

/**
 * São TRÊS estados, e por muito tempo houve dois.
 *
 * | | quem não entrou | quem está logado |
 * |---|---|---|
 * | `isPrivate` | vai para `/login` | vê a tela |
 * | nem um nem outro | vê a tela | **vai para `/`** |
 * | **`isPublic`** | vê a tela | **vê a tela** |
 *
 * A linha do meio existe para o `/login`, o `/signup` e o `/forgetpsw`: quem já
 * entrou não tem o que fazer neles, e mandá-lo para o painel é o certo.
 *
 * Só que ela pegava de carona as páginas **públicas de verdade** — o
 * acompanhamento da O.S. (`/os/:token`) e a roleta (`/roleta/:token`). Elas são
 * abertas pelo CLIENTE DA LOJA, que nunca vai estar logado... e por quem trabalha
 * na loja, que está. Para essa pessoa o link da O.S. **abria o CRM**, e o da
 * roleta também — desde 2026-08-27, quando a roleta subiu.
 *
 * O defeito é invisível de dentro: o cliente vê a O.S. normalmente. Quem testa é
 * a loja, logada, e conclui que o link está quebrado.
 */
const Route = ({
	component: Component,
	isPrivate = false,
	isPublic = false,
	...rest
}) => {
	const { isAuth, loading } = useContext(AuthContext);

	/*
	 * A regra mora em `helpers/destinoDaRota`, onde ela é testável. Foi um dos
	 * `if` daqui que mandava o link público da O.S. para o painel, e ele estava
	 * assim desde que a página pública nasceu — sem teste que pudesse pegar.
	 */
	const destino = destinoDaRota({ isAuth, isPrivate, isPublic });

	if (destino === DESTINO.LOGIN) {
		return (
			<>
				{loading && <BackdropLoading />}
				<Redirect to={{ pathname: "/login", state: { from: rest.location } }} />
			</>
		);
	}

	if (destino === DESTINO.PAINEL) {
		return (
			<>
				{loading && <BackdropLoading />}
				<Redirect to={{ pathname: "/", state: { from: rest.location } }} />;
			</>
		);
	}

	return (
		<>
			{loading && <BackdropLoading />}
			<RouterRoute {...rest} component={Component} />
		</>
	);
};

export default Route;
