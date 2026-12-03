import { Sequelize } from "sequelize-typescript";
import User from "../models/User";
import Setting from "../models/Setting";
import Contact from "../models/Contact";
import Ticket from "../models/Ticket";
import Whatsapp from "../models/Whatsapp";
import ContactCustomField from "../models/ContactCustomField";
import Message from "../models/Message";
import Queue from "../models/Queue";
import WhatsappQueue from "../models/WhatsappQueue";
import UserQueue from "../models/UserQueue";
import Company from "../models/Company";
import Plan from "../models/Plan";
import TicketNote from "../models/TicketNote";
import TicketParticipant from "../models/TicketParticipant";
import Task from "../models/Task";
import QuickMessage from "../models/QuickMessage";
import QuickMessageCategory from "../models/QuickMessageCategory";
import Help from "../models/Help";
import TicketTraking from "../models/TicketTraking";
import UserRating from "../models/UserRating";
import SatisfactionSurvey from "../models/SatisfactionSurvey";
import QueueOption from "../models/QueueOption";
import Schedule from "../models/Schedule";
import Tag from "../models/Tag";
import TicketTag from "../models/TicketTag";
import ContactList from "../models/ContactList";
import ContactListItem from "../models/ContactListItem";
import Campaign from "../models/Campaign";
import CampaignSetting from "../models/CampaignSetting";
import Baileys from "../models/Baileys";
import CampaignShipping from "../models/CampaignShipping";
import CampaignChannel from "../models/CampaignChannel";
import MaposIntegration from "../models/MaposIntegration";
import GestaoClickIntegration from "../models/GestaoClickIntegration";
import Announcement from "../models/Announcement";
import AnnouncementView from "../models/AnnouncementView";
import Chat from "../models/Chat";
import ChatUser from "../models/ChatUser";
import ChatMessage from "../models/ChatMessage";
import Invoices from "../models/Invoices";
import Subscriptions from "../models/Subscriptions";
import BaileysChats from "../models/BaileysChats";
import Files from "../models/Files";
import FilesOptions from "../models/FilesOptions";
import Prompt from "../models/Prompt";
import QueueIntegrations from "../models/QueueIntegrations";
import KanbanAutomation from "../models/KanbanAutomation";
import KanbanAutomationRun from "../models/KanbanAutomationRun";
import TicketCustomField from "../models/TicketCustomField";
import TicketReferral from "../models/TicketReferral";
import TicketOrigin from "../models/TicketOrigin";
import TicketEvent from "../models/TicketEvent";
import TicketValueHistory from "../models/TicketValueHistory";
import LeadOriginRule from "../models/LeadOriginRule";
import GoogleAdsCredential from "../models/GoogleAdsCredential";
import TicketCloseReason from "../models/TicketCloseReason";
import Pipeline from "../models/Pipeline";
import Roulette from "../models/Roulette";
import RoulettePrize from "../models/RoulettePrize";
import RouletteSpin from "../models/RouletteSpin";
import MessageReaction from "../models/MessageReaction";
import ContactAgentField from "../models/ContactAgentField";
import AutomationWebhook from "../models/AutomationWebhook";
import MetaCredential from "../models/MetaCredential";
import MetaAdAccount from "../models/MetaAdAccount";
import MetaConversionConfig from "../models/MetaConversionConfig";
import MetaConversionLog from "../models/MetaConversionLog";
import LeadClick from "../models/LeadClick";
import MediaAsset from "../models/MediaAsset";
import MessageFunnel from "../models/MessageFunnel";
import MessageFunnelStep from "../models/MessageFunnelStep";
import MessageFunnelRun from "../models/MessageFunnelRun";
import TemplateMedia from "../models/TemplateMedia";
import SmsOptOut from "../models/SmsOptOut";
import SmsIntegration from "../models/SmsIntegration";
import SmsMessage from "../models/SmsMessage";
import NtfyIntegration from "../models/NtfyIntegration";
import VoipIntegration from "../models/VoipIntegration";
import Call from "../models/Call";
import ApiToken from "../models/ApiToken";
import TicketDistributionRule from "../models/TicketDistributionRule";
import SalesGoal from "../models/SalesGoal";
import EmailIntegration from "../models/EmailIntegration";
import FiscalSetting from "../models/FiscalSetting";
import ServiceInvoice from "../models/ServiceInvoice";
import EmailOptOut from "../models/EmailOptOut";
import ChargeRuleStep from "../models/ChargeRuleStep";
import ChargeDispatch from "../models/ChargeDispatch";
import GoogleCredential from "../models/GoogleCredential";
import ServiceOrder from "../models/ServiceOrder";
import ServiceOrderItem from "../models/ServiceOrderItem";
import ServiceOrderSituation from "../models/ServiceOrderSituation";
import Product from "../models/Product";
import StockMovement from "../models/StockMovement";
import StockIntegration from "../models/StockIntegration";
import FinancialEntry from "../models/FinancialEntry";
import CashClosing from "../models/CashClosing";
import TechnicianCommissionClosing from "../models/TechnicianCommissionClosing";
import Supplier from "../models/Supplier";
import Purchase from "../models/Purchase";
import PurchaseItem from "../models/PurchaseItem";
import Sale from "../models/Sale";
import SaleItem from "../models/SaleItem";
import SalePayment from "../models/SalePayment";
import UsedDevice from "../models/UsedDevice";
import UsedDeviceCost from "../models/UsedDeviceCost";
import UsedDevicePhoto from "../models/UsedDevicePhoto";
import DevicePrice from "../models/DevicePrice";
import ContactSummary from "../models/ContactSummary";
import KanbanReminderEvent from "../models/KanbanReminderEvent";
import Courier from "../models/Courier";
import Delivery from "../models/Delivery";
import CourierPosition from "../models/CourierPosition";
import { FlowDefaultModel } from "../models/FlowDefault";
import { FlowBuilderModel } from "../models/FlowBuilder";
import { FlowAudioModel } from "../models/FlowAudio";
import { FlowCampaignModel } from "../models/FlowCampaign";
import { FlowImgModel } from "../models/FlowImg";

// eslint-disable-next-line
const dbConfig = require("../config/database");
// import dbConfig from "../config/database";

const sequelize = new Sequelize(dbConfig);

const models = [
  Company,
  User,
  Contact,
  Ticket,
  Message,
  Whatsapp,
  ContactCustomField,
  Setting,
  Queue,
  WhatsappQueue,
  UserQueue,
  Plan,
  TicketNote,
  TicketParticipant,
  Task,
  QuickMessage,
  QuickMessageCategory,
  Help,
  TicketTraking,
  UserRating,
  SatisfactionSurvey,
  QueueOption,
  Schedule,
  Tag,
  TicketTag,
  ContactList,
  ContactListItem,
  Campaign,
  CampaignSetting,
  Baileys,
  CampaignShipping,
  CampaignChannel,
  MaposIntegration,
  GestaoClickIntegration,
  Announcement,
  AnnouncementView,
  Chat,
  ChatUser,
  ChatMessage,
  Invoices,
  Subscriptions,
  BaileysChats,
  Files,
  FilesOptions,
  Prompt,
  QueueIntegrations,
  KanbanAutomation,
  KanbanAutomationRun,
  TicketCustomField,
  TicketReferral,
  TicketOrigin,
  TicketEvent,
  TicketValueHistory,
  LeadOriginRule,
  GoogleAdsCredential,
  TicketCloseReason,
  Pipeline,
  Roulette,
  RoulettePrize,
  RouletteSpin,
  MessageReaction,
  ContactAgentField,
  AutomationWebhook,
  MetaCredential,
  MetaAdAccount,
  MetaConversionConfig,
  MetaConversionLog,
  LeadClick,
  MediaAsset,
  MessageFunnel,
  MessageFunnelStep,
  MessageFunnelRun,
  TemplateMedia,
  SmsOptOut,

  SmsIntegration,
  SmsMessage,
  NtfyIntegration,
  VoipIntegration,
  Call,
  ApiToken,
  TicketDistributionRule,
  SalesGoal,
  EmailIntegration,
  FiscalSetting,
  ServiceInvoice,
  EmailOptOut,
  ChargeRuleStep,
  ChargeDispatch,
  GoogleCredential,
  ServiceOrder,
  ServiceOrderItem,
  ServiceOrderSituation,
  Product,
  StockMovement,
  StockIntegration,
  FinancialEntry,
  CashClosing,
  TechnicianCommissionClosing,
  Supplier,
  Purchase,
  PurchaseItem,
  Sale,
  SaleItem,
  SalePayment,
  UsedDevice,
  UsedDeviceCost,
  UsedDevicePhoto,
  DevicePrice,
  ContactSummary,
  KanbanReminderEvent,
  Courier,
  Delivery,
  CourierPosition,
  FlowDefaultModel,
  FlowBuilderModel,
  FlowAudioModel,
  FlowCampaignModel,
  FlowImgModel,
];

sequelize.addModels(models);

export default sequelize;
