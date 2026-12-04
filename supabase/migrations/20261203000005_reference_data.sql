-- ELIO ROOM Club — reference data (price list from the salon posters, Dec 2026)
insert into app.settings(id) values (1) on conflict do nothing;
insert into app.tiers(key,name_tr,name_en,min_spend,discount_percent,benefit_tr,benefit_en,sort) values
('BRONZE','Bronze','Bronze',30000,5,'Seçili hizmetlerde %5 indirim','5% off selected services',1),
('SILVER','Silver','Silver',45000,10,'Tüm hizmetlerde %10 indirim','10% off all services',2),
('GOLD','Gold','Gold',60000,15,'%15 indirim + öncelikli randevu','15% off + priority booking',3);
insert into app.service_groups(key,name_tr,name_en,sort) values ('brow_lash','Kaş & Kirpik','Brows & Lashes',1),('nails','Tırnak','Nails',2),('skin_laser','Cilt & Lazer','Skin & Laser',3);
insert into app.service_categories(id,group_id,name_tr,name_en,sort) values (1,(select id from app.service_groups where key='brow_lash'),'Kaş Bakımı','Brow Care',1);
insert into app.services(category_id,name_tr,name_en,note_tr,note_en,price,price_max,old_price,sort) values
(1,'Kaş Laminasyonu','Brow Lamination',null,null,1800,null,null,1),
(1,'Ölçülü Kaş Alımı','Brow Shaping',null,null,900,null,null,2),
(1,'Bıyık Alımı','Upper Lip',null,null,200,null,null,3);
insert into app.service_categories(id,group_id,name_tr,name_en,sort) values (2,(select id from app.service_groups where key='brow_lash'),'Kirpik Bakımı','Lash Care',2);
insert into app.services(category_id,name_tr,name_en,note_tr,note_en,price,price_max,old_price,sort) values
(2,'Kirpik Lifting','Lash Lift',null,null,1400,null,null,1);
insert into app.service_categories(id,group_id,name_tr,name_en,sort) values (3,(select id from app.service_groups where key='brow_lash'),'Kaş Vitamini','Brow Vitamin',3);
insert into app.services(category_id,name_tr,name_en,note_tr,note_en,price,price_max,old_price,sort) values
(3,'Kaş Vitamini – Tek Seans','Brow Vitamin – Single Session',null,null,2000,null,null,1);
insert into app.service_categories(id,group_id,name_tr,name_en,sort) values (4,(select id from app.service_groups where key='brow_lash'),'İpek Kirpik','Eyelash Extensions',4);
insert into app.services(category_id,name_tr,name_en,note_tr,note_en,price,price_max,old_price,sort) values
(4,'Naturel İpek Kirpik','Natural Lash Extensions',null,null,2500,null,null,1),
(4,'2D – 3D İpek Kirpik','2D – 3D Lash Extensions',null,null,3000,null,null,2),
(4,'4D – 5D İpek Kirpik','4D – 5D Lash Extensions',null,null,3500,null,null,3),
(4,'Rus Volüm Kirpik','Russian Volume Lashes',null,null,4000,null,null,4),
(4,'Kirpik Çıkarma','Lash Removal',null,null,700,null,null,5);
insert into app.service_categories(id,group_id,name_tr,name_en,sort) values (5,(select id from app.service_groups where key='brow_lash'),'Avantajlı Paketler','Care Combinations',5);
insert into app.services(category_id,name_tr,name_en,note_tr,note_en,price,price_max,old_price,sort) values
(5,'Kaş Laminasyonu + Kirpik Lifting','Brow Lamination + Lash Lift',null,null,3000,null,3200,1),
(5,'Ölçülü Kaş Alımı + Bıyık Alımı','Brow Shaping + Upper Lip',null,null,1050,null,1100,2);
insert into app.service_categories(id,group_id,name_tr,name_en,sort) values (6,(select id from app.service_groups where key='nails'),'El Bakımı','Hand Care',6);
insert into app.services(category_id,name_tr,name_en,note_tr,note_en,price,price_max,old_price,sort) values
(6,'Manikür','Manicure','Kadın','Women',900,null,null,1),
(6,'Manikür','Manicure','Erkek','Men',1200,null,null,2),
(6,'El Kalıcı Oje','Gel Polish (Hands)','Manikür dahil','Manicure included',1300,null,null,3),
(6,'Protez Tırnak','Nail Extensions','Manikür + kalıcı oje','Manicure + gel polish',1800,null,null,4),
(6,'Jel Güçlendirme','Gel Strengthening',null,null,1500,null,null,5),
(6,'Protez Tırnak Bakımı','Extension Refill',null,null,1600,null,null,6);
insert into app.service_categories(id,group_id,name_tr,name_en,sort) values (7,(select id from app.service_groups where key='nails'),'Ayak Bakımı','Foot Care',7);
insert into app.services(category_id,name_tr,name_en,note_tr,note_en,price,price_max,old_price,sort) values
(7,'Pedikür','Pedicure','Kadın','Women',1100,null,null,1),
(7,'Pedikür','Pedicure','Erkek','Men',1400,null,null,2),
(7,'Ayak Kalıcı Oje','Gel Polish (Feet)','Pedikür dahil','Pedicure included',1600,null,null,3),
(7,'Ayak Baş Parmak Tek Protez','Big Toe Extension',null,null,350,null,null,4),
(7,'Ayak Komple Protez','Full Toe Extensions','Pedikür + kalıcı oje dahil','Pedicure + gel polish included',2800,null,null,5),
(7,'Medikal Pedikür','Medical Pedicure','Kadın','Women',1600,null,null,6),
(7,'Medikal Pedikür','Medical Pedicure','Erkek','Men',1800,null,null,7);
insert into app.service_categories(id,group_id,name_tr,name_en,sort) values (8,(select id from app.service_groups where key='nails'),'Nail Art & Ek Hizmetler','Nail Art & Extras',8);
insert into app.services(category_id,name_tr,name_en,note_tr,note_en,price,price_max,old_price,sort) values
(8,'Ombre','Ombre',null,null,350,null,null,1),
(8,'French','French',null,null,300,null,null,2),
(8,'Taş Tasarımı','Stone Design',null,null,50,100,null,3),
(8,'Protez Tırnak Çıkarma','Extension Removal',null,null,300,null,null,4),
(8,'İnci Tozu / Cat Eye','Pearl Powder / Cat Eye',null,null,250,null,null,5),
(8,'10 Parmak Basit Çizim','Simple Art, 10 Nails',null,null,450,null,null,6),
(8,'10 Parmak Detaylı Çizim','Detailed Art, 10 Nails',null,null,1200,null,null,7),
(8,'Tek Tırnak Tamiri','Single Nail Repair',null,null,250,null,null,8);
insert into app.service_categories(id,group_id,name_tr,name_en,sort) values (9,(select id from app.service_groups where key='skin_laser'),'Cilt Bakımı','Skin Care',9);
insert into app.services(category_id,name_tr,name_en,note_tr,note_en,price,price_max,old_price,sort) values
(9,'Classic Cilt Bakımı','Classic Facial',null,null,3000,null,null,1),
(9,'Hydro Facial','Hydro Facial','4 seans','4 sessions',12000,null,null,2),
(9,'Cam Cilt Protokolü','Glass Skin Protocol','4 seans','4 sessions',15000,null,null,3),
(9,'Yoğun Kolajen & Anti-Aging','Intensive Collagen & Anti-Aging',null,null,4000,null,null,4),
(9,'Leke Tedavisi','Pigmentation Treatment','5 seans','5 sessions',16000,null,null,5);
insert into app.service_categories(id,group_id,name_tr,name_en,sort) values (10,(select id from app.service_groups where key='skin_laser'),'Lazer Epilasyon','Laser Hair Removal',10);
insert into app.services(category_id,name_tr,name_en,note_tr,note_en,price,price_max,old_price,sort) values
(10,'Bacak','Legs',null,null,3000,null,null,1),
(10,'Kol','Arms',null,null,2000,null,null,2),
(10,'Genital Bölge','Bikini Area',null,null,2000,null,null,3),
(10,'Koltuk Altı','Underarms',null,null,1000,null,null,4),
(10,'Bıyık','Upper Lip',null,null,1000,null,null,5),
(10,'Bıyık ve Çene','Upper Lip & Chin',null,null,2000,null,null,6),
(10,'3 Bölge – Tek Seans','3 Areas – Single Session',null,null,5000,null,null,7),
(10,'3 Bölge – 8 Seans Paket','3 Areas – 8-Session Package',null,null,20000,null,null,8);
select setval(pg_get_serial_sequence('app.service_categories','id'), (select max(id) from app.service_categories));
-- TEST PHASE ONLY: staff accounts tied to Supabase Auth test phone numbers.
-- Remove before launch:  delete from app.staff where phone like '+9050000000%';
insert into app.staff(full_name, phone, role) values
  ('Yönetici (test)',  '+905000000001', 'owner'),
  ('Resepsiyon (test)', '+905000000002', 'reception')
on conflict (phone) do nothing;
