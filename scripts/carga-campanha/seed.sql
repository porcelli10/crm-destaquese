insert into "Companies"(id,name,status,"createdAt","updatedAt") values (1,'Empresa Teste',true,now(),now());
insert into "Users"(id,name,email,"passwordHash",profile,"companyId","createdAt","updatedAt") values (1,'Admin','a@a.com','x','admin',1,now(),now());
insert into "Whatsapps"(id,name,status,channel,"companyId","isDefault","createdAt","updatedAt") values (1,'Conexao Teste','CONNECTED','official',1,true,now(),now());
insert into "ContactLists"(id,name,"companyId","createdAt","updatedAt") values (1,'Lista 10780',1,now(),now());
insert into "ContactListItems"(name,number,email,"contactListId","companyId","isWhatsappValid","createdAt","updatedAt")
  select 'Contato '||g, (5511900000000+g)::text, null, 1, 1, true, now(), now() from generate_series(1,10780) g;
insert into "Campaigns"(id,name,status,"scheduledAt","companyId","contactListId","whatsappId","audienceSource","createdAt","updatedAt")
  values (1,'Carga 10780','PROGRAMADA',now()+interval '1 hour',1,1,1,'list',now(),now());
insert into "CampaignChannels"("campaignId",channel,position,"delayMinutes","templateName","templateLanguage","createdAt","updatedAt")
  values (1,'whatsapp',0,0,'teste','pt_BR',now(),now());
select setval(pg_get_serial_sequence('"Companies"','id'),10), setval(pg_get_serial_sequence('"Users"','id'),10), setval(pg_get_serial_sequence('"Whatsapps"','id'),10), setval(pg_get_serial_sequence('"ContactLists"','id'),10), setval(pg_get_serial_sequence('"Campaigns"','id'),10);
