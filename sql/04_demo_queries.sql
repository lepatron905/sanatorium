-- Открыть в Query Tool базы sanatorium после npm run db:init.
-- Запросы можно выполнять по одному. В начале сессии выполните обе команды SET.
SET search_path = san, public;
SET TIME ZONE 'Europe/Moscow';

-- 1. Краткий состав схемы
SELECT table_name,table_type FROM information_schema.tables
 WHERE table_schema='san' ORDER BY table_type,table_name;
SELECT routine_name,routine_type FROM information_schema.routines
 WHERE routine_schema='san' ORDER BY routine_type,routine_name;
SELECT DISTINCT trigger_name,event_object_table FROM information_schema.triggers
 WHERE trigger_schema='san';

-- 2. Расписание и прайс-лист
SELECT * FROM san.schedule WHERE day=current_date ORDER BY start;
SELECT * FROM san.price_list ORDER BY category,name;

-- 3. Поиск клиентов и услуг
SELECT id,name,phone FROM san.clients WHERE lower(name) LIKE lower('%крыл%');
SELECT * FROM san.price_list WHERE lower(name) LIKE lower('%массаж%');
SELECT * FROM san.service_clients(1);

-- 4. Коллекции услуг и подбор времени
SELECT * FROM san.personnel;
SELECT san.next_slot(current_date+1,1,1,1) AS free_time;

-- 5. Отчёт и контрольная сумма
SELECT * FROM san.guest_report(current_date-6,current_date);
SELECT count(DISTINCT client_id) AS guests,sum(days) AS guest_days,
       sum(visits) AS procedures,sum(total) AS amount
FROM san.guest_report(current_date-6,current_date);

-- 6. Последние события
SELECT e.id,e.happened_at,e.appointment_id,u.login,e.status
 FROM san.events e LEFT JOIN san.users u ON e.actor_id=u.id ORDER BY e.id DESC LIMIT 10;

-- 7. Демонстрация процедуры и триггеров с откатом на свежей базе.
-- Выделите блок от BEGIN до ROLLBACK целиком, затем посмотрите результаты SELECT.
BEGIN;
CALL san.book(2,1,1,1,current_date+1+time '16:00');
SELECT * FROM san.schedule WHERE day=current_date+1 AND start='16:00';
SELECT * FROM san.events ORDER BY id DESC LIMIT 1;
ROLLBACK;
