-- =====================================================================================
-- Migración: Políticas y Manuales (autoservicio)                                  (MySQL 8.4)
--
-- Qué hace:
--   · Crea la tabla `documentos` (manuales y políticas; el archivo va en la BD).
--   · Agrega el permiso `gestionar_documentos` al rol administrador (publicar/editar/retirar).
--     Todos los usuarios con sesión pueden consultar y descargar.
-- Es IDEMPOTENTE y no toca otros datos.
--
--     mysql -u root -p --default-character-set=utf8mb4 portal_viaticos < db/migraciones/2026-12-politicas-manuales.sql
-- =====================================================================================

SET NAMES utf8mb4;
USE portal_viaticos;

CREATE TABLE IF NOT EXISTS documentos (
  id              VARCHAR(40)  NOT NULL,
  titulo          VARCHAR(150) NOT NULL,
  categoria       ENUM('manual','politica') NOT NULL,
  descripcion     VARCHAR(500) NOT NULL DEFAULT '',
  archivo_nombre  VARCHAR(200) NOT NULL,
  mime            VARCHAR(100) NOT NULL,
  tamano          INT          NOT NULL,
  contenido       LONGBLOB     NOT NULL,
  subido_por      VARCHAR(40)  NULL,
  created_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  CONSTRAINT fk_documentos_usuario FOREIGN KEY (subido_por) REFERENCES usuarios (id) ON DELETE SET NULL
) ENGINE=InnoDB COMMENT='Políticas y Manuales (autoservicio): todos consultan, gestionar_documentos publica';

UPDATE roles SET permisos = JSON_SET(permisos, '$.gestionar_documentos', TRUE) WHERE nombre = 'administrador';
