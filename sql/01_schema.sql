-- PostgreSQL 16. Выполнять в новой БД, в одной транзакции с 02_demo.sql.
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE SCHEMA san;
SET search_path = san, public;

CREATE TABLE clients (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(120) NOT NULL CHECK (length(trim(name)) >= 3),
  phone varchar(16) NOT NULL CHECK (phone ~ '^\+?[0-9]{10,15}$'),
  birth date NOT NULL CHECK (birth <= current_date),
  UNIQUE (name, birth, phone)
);
CREATE INDEX client_name_idx ON clients USING gin (lower(name) gin_trgm_ops);
CREATE INDEX client_phone_idx ON clients USING gin (phone gin_trgm_ops);

-- Обе даты включены. В один день клиент может иметь только один заезд.
CREATE TABLE stays (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  client_id integer NOT NULL REFERENCES clients,
  arrival date NOT NULL,
  departure date NOT NULL,
  room varchar(12) NOT NULL CHECK (trim(room) <> ''),
  CHECK (departure >= arrival),
  EXCLUDE USING gist (client_id WITH =, daterange(arrival,departure,'[]') WITH &&)
);

CREATE TABLE services (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(100) NOT NULL UNIQUE CHECK(length(trim(name)) >= 2),
  category varchar(60) NOT NULL,
  minutes integer NOT NULL CHECK (minutes BETWEEN 5 AND 180),
  price numeric(10,2) NOT NULL CHECK (price > 0),
  active boolean NOT NULL DEFAULT true
);
CREATE INDEX service_name_idx ON services USING gin (lower(name) gin_trgm_ops);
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
  EXCLUDE USING gist (staff_id WITH =, tsrange(starts_at,ends_at,'[)') WITH &&)
    WHERE (status <> 'cancelled'),
  EXCLUDE USING gist (client_id WITH =, tsrange(starts_at,ends_at,'[)') WITH &&)
    WHERE (status <> 'cancelled')
);
CREATE INDEX schedule_idx ON appointments(starts_at);
CREATE INDEX visits_idx ON appointments(stay_id,service_id);
CREATE TABLE events (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  appointment_id integer NOT NULL REFERENCES appointments,
  actor_id integer REFERENCES users,
  status text NOT NULL,
  happened_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION prepare_booking() RETURNS trigger LANGUAGE plpgsql AS $$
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

CREATE FUNCTION log_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO events(appointment_id,actor_id,status)
  VALUES (NEW.id, nullif(current_setting('san.actor',true),'')::int, NEW.status);
  PERFORM pg_notify('schedule_changed', NEW.id::text);
  RETURN NEW;
END $$;
CREATE TRIGGER booking_event AFTER INSERT OR UPDATE OF status ON appointments
FOR EACH ROW EXECUTE FUNCTION log_event();

CREATE PROCEDURE book(p_actor int,p_stay int,p_service int,p_staff int,p_start timestamp)
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM users WHERE id=p_actor AND active AND role IN ('admin','registrar')) THEN
    RAISE EXCEPTION 'Недостаточно прав';
  END IF;
  IF p_start < localtimestamp THEN RAISE EXCEPTION 'Выберите будущее время'; END IF;
  PERFORM set_config('san.actor',p_actor::text,true);
  INSERT INTO appointments(stay_id,service_id,staff_id,starts_at)
  VALUES(p_stay,p_service,p_staff,p_start);
END $$;

CREATE PROCEDURE change_status(p_actor int,p_id int,p_status text)
LANGUAGE plpgsql AS $$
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
  PERFORM set_config('san.actor',p_actor::text,true);
  UPDATE appointments SET status=p_status WHERE id=p_id;
END $$;

CREATE PROCEDURE purge_sessions() LANGUAGE sql AS $$
  DELETE FROM sessions WHERE expires_at<=now();
$$;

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

CREATE FUNCTION guest_report(d1 date,d2 date)
RETURNS TABLE (id int, client_id int, name varchar,room varchar,arrival date,
  departure date,days int,visits bigint,total numeric)
LANGUAGE sql STABLE AS $$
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
LANGUAGE sql STABLE AS $$
  SELECT c.id,c.name,c.phone,count(*),max(a.starts_at::date)
  FROM clients c JOIN appointments a ON c.id=a.client_id
  WHERE a.service_id=p_service AND a.status='done' GROUP BY c.id ORDER BY c.name;
$$;
-- Первый свободный интервал с шагом в пять минут.
CREATE FUNCTION next_slot(p_day date,p_stay int,p_service int,p_staff int)
RETURNS text LANGUAGE sql STABLE AS $$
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
REVOKE ALL ON ALL ROUTINES IN SCHEMA san FROM PUBLIC;
