const rules = {
	user: {
		static: [],
		// O "Todos" da lista (e o filtro por atendente) também vale para o
		// atendente com "Ver todas as conversas" ligado no cadastro. Quem chama
		// passa o usuário logado em `data`.
		dynamic: {
			"tickets-manager:showall": (usuario) =>
				usuario?.verTodasConversas === true,
		},
	},

	admin: {
		static: [
			"dashboard:view",
			"drawer-admin-items:view",
			"tickets-manager:showall",
			"user-modal:editProfile",
			"user-modal:editQueues",
			"ticket-options:deleteTicket",
			"contacts-page:deleteContact",
			"connections-page:actionButtons",
			"connections-page:addConnection",
			"connections-page:editOrDeleteConnection"
		],
	},
};

export default rules;
