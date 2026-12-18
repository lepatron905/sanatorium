-- Инициализатор заменяет __APP_ROLE__ на имя вновь созданной роли PostgreSQL.
GRANT USAGE ON SCHEMA san TO __APP_ROLE__;
GRANT SELECT ON ALL TABLES IN SCHEMA san TO __APP_ROLE__;
GRANT INSERT, UPDATE ON san.clients, san.services, san.staff, san.users TO __APP_ROLE__;
GRANT INSERT, DELETE ON san.staff_services, san.sessions TO __APP_ROLE__;
GRANT INSERT ON san.stays, san.appointments, san.events TO __APP_ROLE__;
GRANT UPDATE(status) ON san.appointments TO __APP_ROLE__;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA san TO __APP_ROLE__;
GRANT EXECUTE ON ALL ROUTINES IN SCHEMA san TO __APP_ROLE__;
