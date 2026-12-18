-- Все данные учебные. Отсчёт от дня установки базы.
SET search_path = san, public;
INSERT INTO clients(name,phone,birth) VALUES
 ('Алексеева Марина Игоревна','+70000000101','1984-05-12'),
 ('Белов Николай Андреевич','+70000000102','1962-01-21'),
 ('Крылова Елена Павловна','+70000000103','1975-09-11'),
 ('Смирнов Павел Денисович','+70000000104','1981-12-02'),
 ('Орлова Анна Юрьевна','+70000000105','1996-11-18'),
 ('Громов Дмитрий Олегович','+70000000106','1980-04-16'),
 ('Мельникова Ирина Сергеевна','+70000000107','1991-09-08'),
 ('Зуев Игорь Львович','+70000000108','1971-07-14'),
 ('Волкова Софья Романовна','+70000000109','1989-11-30'),
 ('Кузнецов Роман Ильич','+70000000110','1965-09-01');
INSERT INTO stays(client_id,arrival,departure,room)
 SELECT id,current_date-8+(id%4),current_date+7+id,(200+id)::text FROM clients WHERE id<=9 ORDER BY id;
INSERT INTO stays(client_id,arrival,departure,room) VALUES
 (10,current_date-15,current_date-3,'310'),(1,current_date-39,current_date-30,'105');
INSERT INTO services(name,category,minutes,price) VALUES
 ('Классический массаж','Массаж',40,1800),
 ('Жемчужная ванна','Водолечение',20,850),
 ('Лечебная гимнастика','ЛФК',30,650),
 ('Магнитотерапия','Физиотерапия',20,700),
 ('Массаж спины','Массаж',25,1200),
 ('Хвойная ванна','Водолечение',20,900),
 ('Скандинавская ходьба','ЛФК',60,550),
 ('Электрофорез','Физиотерапия',20,750);
INSERT INTO staff(name,specialty,office) VALUES
 ('Морозова Ольга Викторовна','Массажист','104'),
 ('Соколов Илья Петрович','Специалист по водолечению','112'),
 ('Котова Вера Андреевна','Инструктор ЛФК','201'),
 ('Власов Алексей Олегович','Физиотерапевт','207'),
 ('Зорина Дарья Максимовна','Массажист','105');
INSERT INTO staff_services VALUES (1,1),(1,5),(2,2),(2,6),(3,3),(3,7),(4,4),(4,8),(5,1),(5,5);
INSERT INTO appointments(stay_id,service_id,staff_id,starts_at,status)
 SELECT i, i, 1+(i-1)%4, current_date-2+time '09:00'+(i-1)*interval '1 hour','done'
 FROM generate_series(1,8) i;
INSERT INTO appointments(stay_id,service_id,staff_id,starts_at,status) VALUES
 (2,1,1,current_date-1+time '09:00','done'),
 (1,1,1,current_date-1+time '11:00','done'),
 (4,5,1,current_date-1+time '14:00','planned'),
 (3,1,1,current_date-1+time '15:00','cancelled');
INSERT INTO appointments(stay_id,service_id,staff_id,starts_at,status)
 SELECT i,i,1+(i-1)%4,current_date+time '09:00'+(i-1)*interval '1 hour',
  CASE WHEN i=6 THEN 'cancelled' ELSE 'planned' END
 FROM generate_series(1,8) i;
INSERT INTO appointments(stay_id,service_id,staff_id,starts_at)
 VALUES (1,2,2,current_date+1+time '10:00'),(2,5,1,current_date+1+time '11:00');
