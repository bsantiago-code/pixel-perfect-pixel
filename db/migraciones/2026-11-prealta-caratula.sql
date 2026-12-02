-- =====================================================================================
-- Migración: Validación bancaria en el Pre-Registro                    (MySQL 8.4)
--
-- Qué hace:
--   1. prealtas → columnas de revisión: clabe_en_caratula, motivo_rechazo, usuario_id,
--                 revisado_por, revisado_at.
--   2. prealta_archivos → tabla nueva con la carátula del Estado de Cuenta (LONGBLOB).
--
-- Es IDEMPOTENTE: se puede ejecutar varias veces; no borra datos.
-- Úsalo en bases que ya existen (con `npm run db:setup` no hace falta: schema.sql ya lo incluye,
-- pero db:setup BORRA todo).
--
-- Ejecución:
--     mysql -u root -p --default-character-set=utf8mb4 portal_viaticos < db/migraciones/2026-11-prealta-caratula.sql
-- =====================================================================================

SET NAMES utf8mb4;
USE portal_viaticos;

-- 1. Columnas de prealtas (solo si faltan).
SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'prealtas' AND COLUMN_NAME = 'clabe_en_caratula') = 0,
  'ALTER TABLE prealtas ADD COLUMN clabe_en_caratula ENUM(''coincide'',''no_encontrada'',''no_verificable'') NULL COMMENT ''Comparación automática de la CLABE con el texto de la carátula (PDF)'' AFTER status',
  'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'prealtas' AND COLUMN_NAME = 'motivo_rechazo') = 0,
  'ALTER TABLE prealtas ADD COLUMN motivo_rechazo VARCHAR(500) NULL AFTER clabe_en_caratula',
  'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'prealtas' AND COLUMN_NAME = 'usuario_id') = 0,
  'ALTER TABLE prealtas ADD COLUMN usuario_id VARCHAR(40) NULL COMMENT ''Usuario creado al aprobar'' AFTER motivo_rechazo',
  'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'prealtas' AND COLUMN_NAME = 'revisado_por') = 0,
  'ALTER TABLE prealtas ADD COLUMN revisado_por VARCHAR(40) NULL AFTER usuario_id',
  'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'prealtas' AND COLUMN_NAME = 'revisado_at') = 0,
  'ALTER TABLE prealtas ADD COLUMN revisado_at DATETIME(3) NULL AFTER revisado_por',
  'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

ALTER TABLE prealtas MODIFY COLUMN status VARCHAR(20) NOT NULL DEFAULT 'pendiente'
  COMMENT 'pendiente | aprobado | rechazado';

-- 2. Carátula del Estado de Cuenta.
CREATE TABLE IF NOT EXISTS prealta_archivos (
  prealta_id  VARCHAR(40)  NOT NULL,
  nombre      VARCHAR(200) NOT NULL,
  mime        VARCHAR(100) NOT NULL,
  tamano      INT          NOT NULL,
  contenido   LONGBLOB     NOT NULL,
  created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (prealta_id),
  CONSTRAINT fk_parch_prealta FOREIGN KEY (prealta_id) REFERENCES prealtas (id) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='Carátula del Estado de Cuenta del Pre-Registro (siempre en BD)';

SELECT 'Migración prealta-caratula aplicada' AS resultado;
