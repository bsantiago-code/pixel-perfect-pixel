-- =====================================================================================
-- Migración: Alertas por correo del flujo de viáticos                     (MySQL 8.4)
--
-- Qué hace:
--   1. alertas_programadas → registro de las alertas semanales ya enviadas (clave + periodo): evita que la alerta de
--                            Tesorería salga dos veces el mismo día aunque haya reinicios o varias instancias de la API.
--   2. configuracion       → claves de las alertas. El interruptor `alertas_viaticos_activo` queda APAGADO: mientras
--                            esté apagado los correos solo se registran (estado 'omitido') y no le llegan a nadie.
--
-- Es IDEMPOTENTE: se puede ejecutar varias veces; no borra datos ni pisa la configuración ya guardada.
--
-- Ejecución:
--     mysql -u root -p --default-character-set=utf8mb4 portal_viaticos < db/migraciones/2026-12-alertas-viaticos.sql
-- =====================================================================================

SET NAMES utf8mb4;
USE portal_viaticos;

CREATE TABLE IF NOT EXISTS alertas_programadas (
  clave       VARCHAR(60)  NOT NULL COMMENT 'Tipo de alerta, p. ej. tesoreria_semanal',
  periodo     VARCHAR(20)  NOT NULL COMMENT 'Fecha (hora de México) o semana a la que corresponde el envío',
  enviado_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (clave, periodo)
) ENGINE=InnoDB COMMENT='Alertas periódicas ya enviadas (una sola vez por periodo)';

INSERT INTO configuracion (clave, valor) VALUES
  ('alertas_viaticos_activo', 'false'),
  ('alertas_buzon_pruebas', '""'),
  ('alertas_finanzas_destinatarios', '"alberto.felix@cklass.net"'),
  ('alertas_tesoreria_destinatarios', '"alberto.felix@cklass.net, teresa.garcia@cklass.net, jorge.martinez@cklass.net, mariana.fernandez@cklass.net"'),
  ('alertas_comprobacion_responsable', '"jessica.morales@cklass.net"'),
  ('alertas_tesoreria_dia', '4'),
  ('alertas_tesoreria_hora', '"17:00"'),
  ('portal_url', '""')
ON DUPLICATE KEY UPDATE clave = clave;

-- Verificación rápida:
--   SELECT clave, valor FROM configuracion WHERE clave LIKE 'alertas_%' OR clave = 'portal_url';
