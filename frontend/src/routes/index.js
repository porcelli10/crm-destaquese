import React, { useEffect, useState, lazy, Suspense } from "react";
import { BrowserRouter, Switch } from "react-router-dom";
import { ToastContainer } from "react-toastify";

import LoggedInLayout from "../layout";
import BackdropLoading from "../components/BackdropLoading";
import ChunkErrorBoundary from "../components/ChunkErrorBoundary";
import ContentLoading from "../components/ContentLoading";
import { AuthProvider } from "../context/Auth/AuthContext";
import { TicketsContextProvider } from "../context/Tickets/TicketsContext";
import { WhatsAppsProvider } from "../context/WhatsApp/WhatsAppsContext";
import Route from "./Route";

// Login fica no pacote principal de propósito: é a primeira tela e a mais
// frequente. Carregá-la sob demanda acrescentaria uma ida e volta antes de
// qualquer coisa aparecer.
import Login from "../pages/Login/";

/*
 * As telas internas entram por `lazy`, uma a uma.
 *
 * Antes tudo era importado de forma estática: abrir o LOGIN baixava e compilava
 * o FlowBuilder, o Kanban, os dois motores de gráfico e a biblioteca de
 * planilhas. O resultado era um `2.chunk.js` de 1 MB comprimido (mais de 4 MB
 * depois de descomprimir) que o navegador precisava analisar antes de mostrar
 * o campo de e-mail.
 *
 * Agora cada tela vira um arquivo próprio, buscado quando é aberta pela
 * primeira vez e guardado em cache depois disso.
 */
const ForgetPassword = lazy(() => import("../pages/ForgetPassWord/"));
const PublicServiceOrder = lazy(() => import("../pages/PublicServiceOrder"));
const ServiceOrdersTv = lazy(() => import("../pages/ServiceOrdersTv"));
const PublicRoulette = lazy(() => import("../pages/PublicRoulette"));

const Dashboard = lazy(() => import("../pages/Dashboard/"));
const TicketResponsiveContainer = lazy(() =>
  import("../pages/TicketResponsiveContainer")
);
const Connections = lazy(() => import("../pages/Connections/"));
const SettingsCustom = lazy(() => import("../pages/SettingsCustom/"));
const Financeiro = lazy(() => import("../pages/Financeiro/"));
const Users = lazy(() => import("../pages/Users"));
const Contacts = lazy(() => import("../pages/Contacts/"));
const Queues = lazy(() => import("../pages/Queues/"));
const Tags = lazy(() => import("../pages/Tags/"));
const MessagesAPI = lazy(() => import("../pages/MessagesAPI/"));
const Helps = lazy(() => import("../pages/Helps/"));
const ContactLists = lazy(() => import("../pages/ContactLists/"));
const ContactListItems = lazy(() => import("../pages/ContactListItems/"));
const QuickMessages = lazy(() => import("../pages/QuickMessages/"));
const Kanban = lazy(() => import("../pages/Kanban"));
const Schedules = lazy(() => import("../pages/Schedules"));
const Campaigns = lazy(() => import("../pages/Campaigns"));
const CampaignsConfig = lazy(() => import("../pages/CampaignsConfig"));
const CampaignReport = lazy(() => import("../pages/CampaignReport"));
const Annoucements = lazy(() => import("../pages/Annoucements"));
const GoogleCalendarAdmin = lazy(() => import("../pages/GoogleCalendarAdmin"));
const Chat = lazy(() => import("../pages/Chat"));
const ToDoList = lazy(() => import("../pages/ToDoList/"));
const SalesGoals = lazy(() => import("../pages/SalesGoals/"));
const Files = lazy(() => import("../pages/Files/"));
const Prompts = lazy(() => import("../pages/Prompts"));
const QueueIntegration = lazy(() => import("../pages/QueueIntegration"));
const CampaignsPhrase = lazy(() => import("../pages/CampaignsPhrase"));
const FlowBuilder = lazy(() => import("../pages/FlowBuilder"));
const ServiceOrders = lazy(() => import("../pages/ServiceOrders"));
const Products = lazy(() => import("../pages/Products"));
const Purchases = lazy(() => import("../pages/Purchases"));
const PDV = lazy(() => import("../pages/PDV"));
const UsedDevices = lazy(() => import("../pages/UsedDevices"));
const Deliveries = lazy(() => import("../pages/Deliveries"));
const PublicDelivery = lazy(() => import("../pages/PublicDelivery"));
const Finance = lazy(() => import("../pages/Finance"));
const MarginReport = lazy(() => import("../pages/MarginReport"));
const TechnicianCommissions = lazy(() => import("../pages/TechnicianCommissions"));
const Dre = lazy(() => import("../pages/Dre"));
const Reports = lazy(() => import("../pages/Reports"));
const SellersReport = lazy(() => import("../pages/SellersReport"));
const ClosingsReport = lazy(() => import("../pages/ClosingsReport"));
const BudgetsReport = lazy(() => import("../pages/BudgetsReport"));
const Painel = lazy(() => import("../pages/Painel"));
const Cobrancas = lazy(() => import("../pages/Cobrancas"));
const NotasFiscais = lazy(() => import("../pages/NotasFiscais"));
const MetaAds = lazy(() => import("../pages/MetaAds"));
const LeadOrigins = lazy(() => import("../pages/LeadOrigins"));
const Roulettes = lazy(() => import("../pages/Roulettes"));
const Sms = lazy(() => import("../pages/Sms"));
const MessageFunnels = lazy(() => import("../pages/MessageFunnels"));
const Templates = lazy(() => import("../pages/Templates"));
const FlowBuilderConfig = lazy(() => import("../pages/FlowBuilderConfig"));

const Routes = () => {
  const [showCampaigns, setShowCampaigns] = useState(false);

  useEffect(() => {
    const cshow = localStorage.getItem("cshow");
    if (cshow !== undefined) {
      setShowCampaigns(true);
    }
  }, []);

  return (
    <BrowserRouter>
      {/* O limite fica aqui, e não dentro do layout, porque ele precisa cobrir
          os DOIS Suspense — o de fora (telas públicas) e o de dentro (a
          navegação do app). É de um deles que o erro de chunk sobe, e um
          limite abaixo deles não veria nada. Fica dentro dos ThemeProviders
          (o App os monta em volta de <Routes />), então a tela de recuperação
          nasce no modo certo, claro ou escuro. */}
      <ChunkErrorBoundary>
      <AuthProvider>
        <TicketsContextProvider>
          {/* Suspense de fora: vale só para as telas públicas (cadastro e
              recuperação de senha), que ficam fora do layout e não têm moldura
              para preservar. */}
          <Suspense fallback={<BackdropLoading />}>
            <Switch>
              <Route exact path="/login" component={Login} />
              <Route exact path="/forgetpsw" component={ForgetPassword} />
              {/*
                Acompanhamento da O.S. pelo cliente: FORA do LoggedInLayout e
                `isPublic`. Quem abre nao e usuario do CRM — mostrar sidebar e
                barra de atendimento a ele seria confuso, e o `isPrivate`
                jogaria para o login.

                O `isPublic` NAO e redundante com a ausencia do `isPrivate`: sem
                ele, quem ESTA logado era mandado para `/` — e o link da O.S.
                abria o CRM para todo mundo que trabalha na loja. Ver
                `routes/Route.js`.
              */}
              <Route exact path="/os/:token" component={PublicServiceOrder} isPublic />
              {/* Modo TV das O.S.: link por empresa, com token, sem login. */}
              <Route exact path="/os-tv/:token" component={ServiceOrdersTv} isPublic />
              <Route exact path="/entrega/:token" component={PublicDelivery} isPublic />
              {/*
                A roleta premiada, aberta pelo cliente da loja depois de escanear o
                QR code do balcão. Mesma regra da O.S. acima — inclusive o
                `isPublic`: o admin que testasse o QR do proprio balcao caia no
                painel em vez de ver a roleta.
              */}
              <Route exact path="/roleta/:token" component={PublicRoulette} isPublic />
              <WhatsAppsProvider>
                <LoggedInLayout>
                  {/* Suspense de dentro, e é ele que atende a navegação do
                      app. Antes existia só o de fora: ao trocar de tela, o
                      React escondia a árvore inteira — menu, barra superior,
                      conteúdo — e deixava apenas o Backdrop, o que aparecia
                      como a tela ficando preta e voltando. Aqui o limite é o
                      miolo: a moldura não pisca. */}
                  <Suspense fallback={<ContentLoading />}>
                  <Route exact path="/" component={Dashboard} isPrivate />
                  <Route exact path="/reports" component={Reports} isPrivate />
                  <Route exact path="/vendedores" component={SellersReport} isPrivate />
                  <Route exact path="/fechamentos" component={ClosingsReport} isPrivate />
                  <Route exact path="/orcamentos" component={BudgetsReport} isPrivate />
                  <Route exact path="/painel" component={Painel} isPrivate />
                  <Route exact path="/cobrancas" component={Cobrancas} isPrivate />
                  <Route exact path="/notas-fiscais" component={NotasFiscais} isPrivate />
                  <Route exact path="/meta-ads" component={MetaAds} isPrivate />
                  <Route
                    exact
                    path="/lead-origins"
                    component={LeadOrigins}
                    isPrivate
                  />
                  <Route
                    exact
                    path="/roulettes"
                    component={Roulettes}
                    isPrivate
                  />
                  <Route exact path="/sms" component={Sms} isPrivate />
                  <Route
                    exact
                    path="/funnels"
                    component={MessageFunnels}
                    isPrivate
                  />
                  <Route
                    exact
                    path="/templates"
                    component={Templates}
                    isPrivate
                  />
                  <Route
                    exact
                    path="/tickets/:ticketId?"
                    component={TicketResponsiveContainer}
                    isPrivate
                  />
                  <Route
                    exact
                    path="/connections"
                    component={Connections}
                    isPrivate
                  />
                  <Route
                    exact
                    path="/quick-messages"
                    component={QuickMessages}
                    isPrivate
                  />
                  <Route exact path="/todolist" component={ToDoList} isPrivate />
                  <Route exact path="/metas" component={SalesGoals} isPrivate />
                  <Route
                    exact
                    path="/schedules"
                    component={Schedules}
                    isPrivate
                  />
                  <Route exact path="/tags" component={Tags} isPrivate />
                  <Route
                    exact
                    path="/service-orders"
                    component={ServiceOrders}
                    isPrivate
                  />
                  <Route
                    exact
                    path="/products"
                    component={Products}
                    isPrivate
                  />
                  <Route
                    exact
                    path="/purchases"
                    component={Purchases}
                    isPrivate
                  />
                  <Route exact path="/pdv" component={PDV} isPrivate />
                  <Route exact path="/finance" component={Finance} isPrivate />
                  <Route exact path="/aparelhos-usados" component={UsedDevices} isPrivate />
                  <Route exact path="/entregas" component={Deliveries} isPrivate />
                  <Route exact path="/margin" component={MarginReport} isPrivate />
                  <Route exact path="/comissoes-tecnicos" component={TechnicianCommissions} isPrivate />
                  <Route exact path="/dre" component={Dre} isPrivate />
                  <Route exact path="/contacts" component={Contacts} isPrivate />
                  <Route exact path="/helps" component={Helps} isPrivate />
                  <Route exact path="/users" component={Users} isPrivate />
                  <Route exact path="/files" component={Files} isPrivate />
                  <Route exact path="/prompts" component={Prompts} isPrivate />
                  <Route
                    exact
                    path="/queue-integration"
                    component={QueueIntegration}
                    isPrivate
                  />

                  <Route
                    exact
                    path="/messages-api"
                    component={MessagesAPI}
                    isPrivate
                  />
                  <Route
                    exact
                    path="/settings"
                    component={SettingsCustom}
                    isPrivate
                  />
                  <Route exact path="/kanban" component={Kanban} isPrivate />
                  <Route
                    exact
                    path="/financeiro"
                    component={Financeiro}
                    isPrivate
                  />
                  <Route exact path="/queues" component={Queues} isPrivate />
                  <Route
                    exact
                    path="/announcements"
                    component={Annoucements}
                    isPrivate
                  />
                  <Route
                    exact
                    path="/agendas-google"
                    component={GoogleCalendarAdmin}
                    isPrivate
                  />
                  <Route exact path="/chats/:id?" component={Chat} isPrivate />
                  {showCampaigns && (
                    <>
                      <Route
                        exact
                        path="/contact-lists"
                        component={ContactLists}
                        isPrivate
                      />
                      <Route
                        exact
                        path="/contact-lists/:contactListId/contacts"
                        component={ContactListItems}
                        isPrivate
                      />
                      <Route
                        exact
                        path="/campaigns"
                        component={Campaigns}
                        isPrivate
                      />
                      <Route
                        exact
                        path="/campaign/:campaignId/report"
                        component={CampaignReport}
                        isPrivate
                      />
                      <Route
                        exact
                        path="/campaigns-config"
                        component={CampaignsConfig}
                        isPrivate
                      />

                      <Route
                        exact
                        path="/phrase-lists"
                        component={CampaignsPhrase}
                        isPrivate
                      />
                      <Route
                        exact
                        path="/flowbuilders"
                        component={FlowBuilder}
                        isPrivate
                      />
                      <Route
                        exact
                        path="/flowbuilder/:id?"
                        component={FlowBuilderConfig}
                        isPrivate
                      />
                    </>
                  )}
                  </Suspense>
                </LoggedInLayout>
              </WhatsAppsProvider>
            </Switch>
          </Suspense>
          <ToastContainer autoClose={3000} />
        </TicketsContextProvider>
      </AuthProvider>
      </ChunkErrorBoundary>
    </BrowserRouter>
  );
};

export default Routes;
