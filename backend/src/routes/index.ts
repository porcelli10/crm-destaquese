import { Router } from "express";

import userRoutes from "./userRoutes";
import authRoutes from "./authRoutes";
import settingRoutes from "./settingRoutes";
import contactRoutes from "./contactRoutes";
import ticketRoutes from "./ticketRoutes";
import whatsappRoutes from "./whatsappRoutes";
import messageRoutes from "./messageRoutes";
import whatsappSessionRoutes from "./whatsappSessionRoutes";
import queueRoutes from "./queueRoutes";
import companyRoutes from "./companyRoutes";
import planRoutes from "./planRoutes";
import ticketNoteRoutes from "./ticketNoteRoutes";
import ticketParticipantRoutes from "./ticketParticipantRoutes";
import contactSummaryRoutes from "./contactSummaryRoutes";
import taskRoutes from "./taskRoutes";
import extensaoWhatsappRoutes from "./extensaoWhatsappRoutes";
import quickMessageRoutes from "./quickMessageRoutes";
import quickMessageCategoryRoutes from "./quickMessageCategoryRoutes";
import helpRoutes from "./helpRoutes";
import dashboardRoutes from "./dashboardRoutes";
import queueOptionRoutes from "./queueOptionRoutes";
import scheduleRoutes from "./scheduleRoutes";
import tagRoutes from "./tagRoutes";
import contactListRoutes from "./contactListRoutes";
import contactListItemRoutes from "./contactListItemRoutes";
import campaignRoutes from "./campaignRoutes";
import campaignSettingRoutes from "./campaignSettingRoutes";
import announcementRoutes from "./announcementRoutes";
import chatRoutes from "./chatRoutes";
import invoiceRoutes from "./invoicesRoutes";
import ticketTagRoutes from "./ticketTagRoutes";
import messageFunnelRoutes from "./messageFunnelRoutes";
import smsRoutes from "./smsRoutes";
import filesRoutes from "./filesRoutes";
import promptRoutes from "./promptRouter";
import queueIntegrationRoutes from "./queueIntegrationRoutes";
import forgotsRoutes from "./forgotPasswordRoutes";
import flowDefaultRoutes from "./flowDefaultRoutes";
import flowBuilder from "./flowBuilderRoutes";
import flowCampaignRoutes from "./flowCampaignRoutes";
import officialWebhookRoutes from "./officialWebhookRoutes";
import officialTemplateRoutes from "./officialTemplateRoutes";
import embeddedSignupRoutes from "./embeddedSignupRoutes";
import instagramRoutes from "./instagramRoutes";
import telegramRoutes from "./telegramRoutes";
import messengerRoutes from "./messengerRoutes";
import hubWebhookRoutes from "./hubWebhookRoutes";
import iasolutionWebhookRoutes from "./iasolutionWebhookRoutes";
import uazapiWebhookRoutes from "./uazapiWebhookRoutes";
import satisfactionSurveyRoutes from "./satisfactionSurveyRoutes";
import kanbanAutomationRoutes from "./kanbanAutomationRoutes";
import kanbanReminderRoutes from "./kanbanReminderRoutes";
import kanbanCustomFieldRoutes from "./kanbanCustomFieldRoutes";
import configCrmApiRoutes from "./configCrmApiRoutes";
import kanbanTemplateRoutes from "./kanbanTemplateRoutes";
import serviceOrderRoutes from "./serviceOrderRoutes";
import technicianCommissionRoutes from "./technicianCommissionRoutes";
import publicServiceOrderRoutes from "./publicServiceOrderRoutes";
import healthRoutes from "./healthRoutes";
import publicLeadOriginRoutes from "./publicLeadOriginRoutes";
import publicRouletteRoutes from "./publicRouletteRoutes";
import publicSmsWebhookRoutes from "./publicSmsWebhookRoutes";
import productRoutes from "./productRoutes";
import maposRoutes from "./maposRoutes";
import gestaoClickRoutes from "./gestaoClickRoutes";
import osApiRoutes from "./osApiRoutes";
import financialRoutes from "./financialRoutes";
import purchaseRoutes from "./purchaseRoutes";
import saleRoutes from "./saleRoutes";
import usedDeviceRoutes from "./usedDeviceRoutes";
import deliveryRoutes from "./deliveryRoutes";
import reportRoutes from "./reportRoutes";
import metaAdsRoutes from "./metaAdsRoutes";
import googleCalendarRoutes from "./googleCalendarRoutes";
import leadOriginRoutes from "./leadOriginRoutes";
import googleAdsRoutes from "./googleAdsRoutes";
import ticketCloseReasonRoutes from "./ticketCloseReasonRoutes";
import pipelineRoutes from "./pipelineRoutes";
import rouletteRoutes from "./rouletteRoutes";
import automationWebhookRoutes from "./automationWebhookRoutes";
import contactAgentFieldRoutes from "./contactAgentFieldRoutes";
import emailIntegrationRoutes from "./emailIntegrationRoutes";
import chargeApiRoutes from "./chargeApiRoutes";
import taskApiRoutes from "./taskApiRoutes";
import funnelRunApiRoutes from "./funnelRunApiRoutes";
import birthdayRoutes from "./birthdayRoutes";
import ntfyRoutes from "./ntfyRoutes";
import voipRoutes from "./voipRoutes";
import apiTokenRoutes from "./apiTokenRoutes";
import ticketDistributionRoutes from "./ticketDistributionRoutes";
import salesGoalRoutes from "./salesGoalRoutes";
import fiscalSettingRoutes from "./fiscalSettingRoutes";
const routes = Router();

routes.use(healthRoutes);
routes.use(userRoutes);
routes.use("/auth", authRoutes);
routes.use(settingRoutes);
routes.use(contactRoutes);
routes.use(ticketRoutes);
routes.use(whatsappRoutes);
routes.use(messageRoutes);
routes.use(messageRoutes);
routes.use(whatsappSessionRoutes);
routes.use(queueRoutes);
routes.use(companyRoutes);
routes.use(planRoutes);
routes.use(ticketNoteRoutes);
routes.use(ticketParticipantRoutes);
routes.use(contactSummaryRoutes);
routes.use(taskRoutes);
routes.use(extensaoWhatsappRoutes);
routes.use(quickMessageRoutes);
routes.use(quickMessageCategoryRoutes);
routes.use(helpRoutes);
routes.use(dashboardRoutes);
routes.use(queueOptionRoutes);
routes.use(scheduleRoutes);
routes.use(tagRoutes);
routes.use(contactListRoutes);
routes.use(contactListItemRoutes);
routes.use(campaignRoutes);
routes.use(campaignSettingRoutes);
routes.use(announcementRoutes);
routes.use(chatRoutes);
routes.use(invoiceRoutes);
routes.use(ticketTagRoutes);
routes.use(messageFunnelRoutes);
routes.use(smsRoutes);
routes.use(filesRoutes);
routes.use(promptRoutes);
routes.use(queueIntegrationRoutes);
routes.use(forgotsRoutes);

routes.use(flowDefaultRoutes);
routes.use(flowBuilder)
routes.use(flowCampaignRoutes)

// WhatsApp API Oficial (Meta Cloud API)
routes.use("/webhooks", officialWebhookRoutes); // Callback URL da Meta
routes.use(officialTemplateRoutes);             // message templates
routes.use(embeddedSignupRoutes);               // Embedded Signup (FB Login for Business)

// Instagram Direct nativo. As mensagens chegam por /webhooks (callback única do
// app na Meta) — aqui ficam só as rotas de conectar a conta.
routes.use(instagramRoutes);

// Telegram (Bot API + Telegram Business): webhook público por conexão.
routes.use(telegramRoutes);

// Messenger nativo (Página do Facebook): conectar a Página. As mensagens chegam
// por /webhooks (object "page").
routes.use(messengerRoutes);

// Hub NotificaMe (WhatsApp / Facebook / Instagram)
routes.use("/hub-webhook", hubWebhookRoutes);   // Webhook cadastrado no painel do NotificaMe

// iaSolution Hub (WhatsApp Cloud API) — URL inclui o id da conexão
routes.use("/iasolution-webhook", iasolutionWebhookRoutes);

// uazapi (uazapiGO — WhatsApp via QR Code) — URL inclui o id da conexão
routes.use("/uazapi-webhook", uazapiWebhookRoutes);

// Automações do Kanban (por coluna)
routes.use(kanbanAutomationRoutes);
routes.use(satisfactionSurveyRoutes);
routes.use(kanbanReminderRoutes);

// Modelos de pipeline (cria as colunas do quadro de uma vez)
routes.use(kanbanTemplateRoutes);

// Campos personalizados do card (API externa)
routes.use(kanbanCustomFieldRoutes);
// Configuração do CRM pela API externa (01/12/2026)
routes.use(configCrmApiRoutes);

// Ordens de Serviço (O.S.)
routes.use(serviceOrderRoutes);
routes.use(technicianCommissionRoutes);

// Acompanhamento da O.S. pelo cliente — PÚBLICO, sem isAuth (ver o arquivo)
routes.use(publicServiceOrderRoutes);
routes.use(publicLeadOriginRoutes);
routes.use(publicRouletteRoutes);

// Status de entrega do SMS, devolvido pelo provedor — PÚBLICO, protegido
// pelo token da empresa (ver o arquivo).
routes.use(publicSmsWebhookRoutes);

// Estoque: catálogo de produtos/peças e o razão de movimentos
routes.use(productRoutes);
routes.use(maposRoutes);
routes.use(gestaoClickRoutes);
routes.use(osApiRoutes);

// Compras e fornecedores (entrada de mercadoria + custo médio)
routes.use(purchaseRoutes);
routes.use(saleRoutes);
routes.use(usedDeviceRoutes);
routes.use(deliveryRoutes);

// Financeiro DA LOJA (contas a receber/pagar) — não confundir com Invoices,
// que é a cobrança da assinatura do CRM.
routes.use(financialRoutes);

// Relatórios (atendimentos, com filtro por etiqueta/fila/atendente/canal)
routes.use(reportRoutes);

// Anuncios da Meta (contas por empresa)
routes.use(metaAdsRoutes);

// Agenda do Google (leitura, exibida na tela de Agendamentos)
routes.use(googleCalendarRoutes);
routes.use(leadOriginRoutes);
routes.use(googleAdsRoutes);
routes.use(ticketCloseReasonRoutes);
routes.use(pipelineRoutes);
routes.use(rouletteRoutes);
routes.use(automationWebhookRoutes);

// Ficha do cliente — a segunda memória, dividida com o agente de IA
routes.use(contactAgentFieldRoutes);
routes.use(emailIntegrationRoutes);
routes.use(chargeApiRoutes);
routes.use(taskApiRoutes);
routes.use(funnelRunApiRoutes);
routes.use(birthdayRoutes);

// Aviso de ligacao: manda o numero do lead para o celular, pelo ntfy
routes.use(ntfyRoutes);

// Ligar pelo CRM (provedor de telefonia): a conta da loja, o botão e o aviso de status.
// O aviso é PÚBLICO, protegido pelo token da empresa na URL (ver o arquivo).
routes.use(voipRoutes);
routes.use(apiTokenRoutes);
routes.use(ticketDistributionRoutes);
routes.use(salesGoalRoutes);
routes.use(fiscalSettingRoutes);

export default routes;
