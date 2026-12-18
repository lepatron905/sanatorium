BEGIN;
SET LOCAL TIME ZONE 'Europe/Moscow';
SET LOCAL search_path = pg_catalog, pg_temp;

DO $check$
DECLARE
  target oid;
BEGIN
  IF current_database() <> 'db_i_a_rodionov' THEN
    RAISE EXCEPTION 'Открыта база %. Выберите db_i_a_rodionov.', current_database();
  END IF;

  SELECT oid INTO target FROM pg_namespace WHERE nspname = 'project';
  IF target IS NULL THEN
    IF NOT has_database_privilege(current_database(), 'CREATE') THEN
      RAISE EXCEPTION 'Нет права создать схему. Попросите администратора создать пустую схему project и выдать USAGE и CREATE на неё.';
    END IF;
    CREATE SCHEMA project;
  ELSE
    IF NOT has_schema_privilege(target, 'USAGE') OR NOT has_schema_privilege(target, 'CREATE') THEN
      RAISE EXCEPTION 'Для существующей схемы project нужны права USAGE и CREATE.';
    END IF;
    IF EXISTS (SELECT FROM pg_class WHERE relnamespace = target)
       OR EXISTS (SELECT FROM pg_proc WHERE pronamespace = target)
       OR EXISTS (SELECT FROM pg_type WHERE typnamespace = target) THEN
      RAISE EXCEPTION 'В project уже есть объекты. Установка остановлена без замены данных. Если проект установлен, запускайте приложение.';
    END IF;
  END IF;
END
$check$;

-- Путь действует только до конца этой транзакции.
SET LOCAL search_path = project, pg_temp;

-- 1. Таблицы и ограничения.
-- int8range(id,id,'[]') представляет один идентификатор. GiST сравнивает
-- такие диапазоны и проверяет пересечение времени без установки расширений.
CREATE TABLE clients (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(120) NOT NULL CHECK (length(trim(name)) >= 3),
  phone varchar(16) NOT NULL CHECK (phone ~ '^\+?[0-9]{10,15}$'),
  birth date NOT NULL CHECK (birth <= current_date),
  UNIQUE (name, birth, phone)
);

-- Обе даты включены. В один день клиент может иметь только один заезд.
CREATE TABLE stays (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id integer NOT NULL REFERENCES clients,
  arrival date NOT NULL,
  departure date NOT NULL,
  room varchar(12) NOT NULL CHECK (trim(room) <> ''),
  CHECK (departure >= arrival),
  EXCLUDE USING gist (int8range(client_id,client_id,'[]') WITH =, daterange(arrival,departure,'[]') WITH &&)
);

CREATE TABLE services (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(100) NOT NULL UNIQUE CHECK(length(trim(name)) >= 2),
  category varchar(60) NOT NULL,
  minutes integer NOT NULL CHECK (minutes BETWEEN 5 AND 180),
  price numeric(10,2) NOT NULL CHECK (price > 0),
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE staff (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(120) NOT NULL,
  specialty varchar(80) NOT NULL,
  office varchar(12) NOT NULL
);
CREATE TABLE staff_services (
  staff_id integer REFERENCES staff,
  service_id integer REFERENCES services,
  PRIMARY KEY (staff_id, service_id)
);

CREATE TABLE users (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  login varchar(40) UNIQUE NOT NULL,
  password_hash text NOT NULL,
  name varchar(120) NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','registrar','specialist')),
  staff_id integer UNIQUE REFERENCES staff,
  active boolean NOT NULL DEFAULT true,
  CHECK ((role = 'specialist') = (staff_id IS NOT NULL))
);
CREATE TABLE sessions (
  token_hash char(64) PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '8 hours'
);
CREATE INDEX expiry_idx ON sessions(expires_at);

-- Время процедур местное. Значение client_id заполняется триггером по заезду.
CREATE TABLE appointments (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  stay_id integer NOT NULL REFERENCES stays,
  client_id integer NOT NULL REFERENCES clients,
  staff_id integer NOT NULL REFERENCES staff,
  service_id integer NOT NULL REFERENCES services,
  starts_at timestamp NOT NULL,
  ends_at timestamp NOT NULL,
  price numeric(10,2) NOT NULL CHECK(price>0),
  status text NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','done','cancelled')),
  CHECK (ends_at > starts_at AND ends_at::date=starts_at::date
         AND starts_at::time >= time '08:00' AND ends_at::time <= time '20:00'),
  EXCLUDE USING gist (int8range(staff_id,staff_id,'[]') WITH =, tsrange(starts_at,ends_at,'[)') WITH &&)
    WHERE (status <> 'cancelled'),
  EXCLUDE USING gist (int8range(client_id,client_id,'[]') WITH =, tsrange(starts_at,ends_at,'[)') WITH &&)
    WHERE (status <> 'cancelled')
);
CREATE INDEX schedule_idx ON appointments(starts_at);
CREATE INDEX visits_idx ON appointments(stay_id,service_id);
CREATE INDEX done_service_idx ON appointments(service_id,client_id,starts_at)
  WHERE status='done';
CREATE TABLE events (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  appointment_id integer NOT NULL REFERENCES appointments,
  actor_id integer REFERENCES users,
  status text NOT NULL,
  happened_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Проверки и журнал событий.
CREATE FUNCTION prepare_booking() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, project, pg_temp AS $$
DECLARE
  visit stays%ROWTYPE;
  item services%ROWTYPE;
BEGIN
  SELECT * INTO STRICT visit FROM stays WHERE id=NEW.stay_id;
  IF NEW.starts_at::date NOT BETWEEN visit.arrival AND visit.departure THEN
    RAISE EXCEPTION 'Дата процедуры выходит за пределы заезда';
  END IF;
  SELECT * INTO STRICT item FROM services WHERE id=NEW.service_id FOR SHARE;
  IF NOT item.active OR NOT EXISTS (
    SELECT 1 FROM staff_services WHERE staff_id=NEW.staff_id AND service_id=NEW.service_id
  ) THEN
    RAISE EXCEPTION 'Услуга недоступна у этого специалиста';
  END IF;
  NEW.client_id := visit.client_id;
  NEW.price := item.price;
  NEW.ends_at := NEW.starts_at + make_interval(mins => item.minutes);
  IF NEW.ends_at::date<>NEW.starts_at::date OR NEW.starts_at::time<'08:00' OR NEW.ends_at::time>'20:00' THEN
    RAISE EXCEPTION 'Процедура должна полностью попадать в интервал с 08:00 до 20:00';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_booking BEFORE INSERT ON appointments
FOR EACH ROW EXECUTE FUNCTION prepare_booking();

CREATE FUNCTION log_event() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, project, pg_temp AS $$
BEGIN
  INSERT INTO events(appointment_id,actor_id,status)
  VALUES (NEW.id, nullif(current_setting('project.actor',true),'')::int, NEW.status);
  PERFORM pg_notify('project_schedule_changed', '');
  RETURN NEW;
END $$;
CREATE TRIGGER booking_event AFTER INSERT OR UPDATE OF status ON appointments
FOR EACH ROW EXECUTE FUNCTION log_event();

-- 3. Операции с записями и сеансами.
CREATE PROCEDURE book(p_actor int,p_stay int,p_service int,p_staff int,p_start timestamp)
LANGUAGE plpgsql
SET search_path = pg_catalog, project, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM users WHERE id=p_actor AND active AND role IN ('admin','registrar')) THEN
    RAISE EXCEPTION 'Недостаточно прав';
  END IF;
  IF p_start < localtimestamp THEN RAISE EXCEPTION 'Выберите будущее время'; END IF;
  PERFORM set_config('project.actor',p_actor::text,true);
  INSERT INTO appointments(stay_id,service_id,staff_id,starts_at)
  VALUES(p_stay,p_service,p_staff,p_start);
END $$;

CREATE PROCEDURE change_status(p_actor int,p_id int,p_status text)
LANGUAGE plpgsql
SET search_path = pg_catalog, project, pg_temp AS $$
DECLARE
  a appointments%ROWTYPE;
  u users%ROWTYPE;
BEGIN
  SELECT * INTO STRICT u FROM users WHERE id=p_actor AND active;
  SELECT * INTO STRICT a FROM appointments WHERE id=p_id FOR UPDATE;
  IF a.status <> 'planned' THEN RAISE EXCEPTION 'Запись уже закрыта'; END IF;
  IF p_status NOT IN ('cancelled','done')
    OR (u.role='registrar' AND p_status <> 'cancelled')
    OR (u.role='specialist' AND (a.staff_id<>u.staff_id OR p_status<>'done')) THEN
    RAISE EXCEPTION 'Недостаточно прав';
  END IF;
  IF p_status='done' AND a.ends_at>localtimestamp THEN
    RAISE EXCEPTION 'Время процедуры ещё не истекло';
  END IF;
  PERFORM set_config('project.actor',p_actor::text,true);
  UPDATE appointments SET status=p_status WHERE id=p_id;
END $$;

CREATE PROCEDURE purge_sessions() LANGUAGE sql
SET search_path = pg_catalog, project, pg_temp AS $$
  DELETE FROM sessions WHERE expires_at<=now();
$$;

-- 4. Представления.
CREATE VIEW price_list AS
  SELECT id,name,category,minutes,price FROM services WHERE active;
CREATE VIEW schedule AS
  SELECT a.id, a.staff_id,a.service_id,a.client_id,c.name AS client,
    s.name AS service, w.name AS specialist,w.office, v.room,a.price,a.status,
    a.starts_at::date AS day, to_char(a.starts_at,'HH24:MI') AS start,
    to_char(a.ends_at,'HH24:MI') AS finish, a.ends_at<=localtimestamp AS can_finish
  FROM appointments a JOIN clients c ON c.id=a.client_id
  JOIN services s ON s.id=a.service_id JOIN staff w ON w.id=a.staff_id
  JOIN stays v ON v.id=a.stay_id;

-- Коллекция идентификаторов услуг передаётся в форму редактирования сотрудника.
CREATE VIEW personnel AS
  SELECT w.*,coalesce(array_agg(ss.service_id ORDER BY ss.service_id)
    FILTER (WHERE ss.service_id IS NOT NULL),'{}'::int[]) AS service_ids
  FROM staff w LEFT JOIN staff_services ss ON w.id=ss.staff_id GROUP BY w.id;

-- 5. Отчёт, список посетителей и подбор времени.
CREATE FUNCTION guest_report(d1 date,d2 date)
RETURNS TABLE (id int, client_id int, name varchar,room varchar,arrival date,
  departure date,days int,visits bigint,total numeric)
LANGUAGE sql STABLE
SET search_path = pg_catalog, project, pg_temp AS $$
  SELECT v.id,c.id,c.name,v.room,v.arrival,v.departure,
    least(v.departure,d2)-greatest(v.arrival,d1)+1,
    count(a.id),coalesce(sum(a.price),0)
  FROM stays v JOIN clients c ON c.id=v.client_id
  LEFT JOIN appointments a ON a.stay_id=v.id AND a.status='done'
    AND a.starts_at>=d1 AND a.starts_at<d2+1
  WHERE v.arrival<=d2 AND v.departure>=d1 AND d1<=d2
  GROUP BY v.id,c.id ORDER BY c.name,v.arrival;
$$;

CREATE FUNCTION service_clients(p_service int)
RETURNS TABLE (id int, name varchar, phone varchar, visits bigint,last_day date)
LANGUAGE sql STABLE
SET search_path = pg_catalog, project, pg_temp AS $$
  SELECT c.id,c.name,c.phone,count(*),max(a.starts_at::date)
  FROM clients c JOIN appointments a ON c.id=a.client_id
  WHERE a.service_id=p_service AND a.status='done' GROUP BY c.id ORDER BY c.name;
$$;
-- Первый свободный интервал с шагом в пять минут.
CREATE FUNCTION next_slot(p_day date,p_stay int,p_service int,p_staff int)
RETURNS text LANGUAGE sql STABLE
SET search_path = pg_catalog, project, pg_temp AS $$
  SELECT to_char(t,'HH24:MI')
  FROM stays v CROSS JOIN services s JOIN staff_services ss ON ss.service_id=s.id
  CROSS JOIN LATERAL generate_series(p_day+time '08:00',
    p_day+time '20:00'-make_interval(mins=>s.minutes),interval '5 min') AS t
  WHERE v.id=p_stay AND s.id=p_service AND s.active AND ss.staff_id=p_staff
    AND p_day BETWEEN v.arrival AND v.departure AND t>=localtimestamp
    AND NOT EXISTS (
      SELECT FROM appointments a
      WHERE a.status<>'cancelled' AND (a.staff_id=p_staff OR a.client_id=v.client_id)
      AND tsrange(a.starts_at,a.ends_at,'[)') &&
          tsrange(t,t+make_interval(mins=>s.minutes),'[)')
    )
  ORDER BY t LIMIT 1;
$$;

-- 6. Права на объекты проекта. Новые роли PostgreSQL не создаются.
REVOKE ALL ON ALL ROUTINES IN SCHEMA project FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA project FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA project FROM PUBLIC;

-- 7. Вымышленные данные. Даты считаются от дня установки.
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

-- 8. Пользователи веб-приложения. Хеши паролей подготовлены с помощью scrypt.
INSERT INTO users(login,password_hash,name,role,staff_id) VALUES
  ('admin','f7bd49b96b31d6a2f28c3395c9872c34:89961966cc095552edb9d3be76a91b8381810e352ce4b2910a88ec386ac98d79209e727193b00c08b22a720ad169011406a78af43e63de1485ea9470a999b46c',
   'Андрей Лебедев','admin',NULL),
  ('reg','2de744bd13404de42b28505b573763f4:14430c719639a460b14acc035f712fc1b3dd8d24afd1d613607edd91855870ab0f70afd69ea90df556c2be800864a4eec01434b4f791b12538f5382f52cc699d',
   'Алина Романова','registrar',NULL),
  ('doctor','40399d4210a57f902f390b31ebd398b2:272772fd7bd07a418da37a03cb63109f6c8681f3a8a1cd9a03cbd0e2140c310de3d35d8e20fec0f7b50f553c8593e9bcfd05ce01b3dbcc271cf882096e3b0928',
   'Ольга Морозова','specialist',1);

COMMIT;

-- Итог на исходных данных. Ожидается 9 таблиц, 3 представления, 10 клиентов,
-- 8 услуг, 5 специалистов, 3 пользователя и 22 записи.
SELECT current_database() AS database_name, 'project' AS schema_name,
       (SELECT count(*) FROM information_schema.tables
         WHERE table_schema='project' AND table_type='BASE TABLE') AS tables,
       (SELECT count(*) FROM information_schema.views
         WHERE table_schema='project') AS views,
       (SELECT count(*) FROM project.clients) AS clients,
       (SELECT count(*) FROM project.services) AS services,
       (SELECT count(*) FROM project.staff) AS staff,
       (SELECT count(*) FROM project.users) AS users,
       (SELECT count(*) FROM project.appointments) AS appointments;
