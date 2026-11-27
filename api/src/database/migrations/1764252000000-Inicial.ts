import { MigrationInterface, QueryRunner } from "typeorm";

export class Inicial1764252000000 implements MigrationInterface {
    name = 'Inicial1764252000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE \`cargos\` (
                \`id\` int NOT NULL AUTO_INCREMENT,
                \`nombre\` varchar(100) NOT NULL,
                \`activo\` tinyint NOT NULL DEFAULT 1,
                UNIQUE INDEX \`IDX_ec179d4a07a589f661cdb02bdd\` (\`nombre\`),
                PRIMARY KEY (\`id\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            CREATE TABLE \`sedes\` (
                \`id\` int NOT NULL AUTO_INCREMENT,
                \`nombre\` varchar(120) NOT NULL,
                \`descripcion\` varchar(255) NULL,
                \`activo\` tinyint NOT NULL DEFAULT 1,
                UNIQUE INDEX \`IDX_518e95904db7c26167b8c71986\` (\`nombre\`),
                PRIMARY KEY (\`id\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            CREATE TABLE \`recipientes\` (
                \`id\` int NOT NULL AUTO_INCREMENT,
                \`nombre\` varchar(80) NOT NULL,
                \`color_fondo\` char(7) NOT NULL DEFAULT '#E2E8EF',
                \`color_borde\` char(7) NOT NULL DEFAULT '#465469',
                \`orden\` smallint NOT NULL DEFAULT '0',
                \`activo\` tinyint NOT NULL DEFAULT 1,
                UNIQUE INDEX \`IDX_ecb19d817654639faa0e486cad\` (\`nombre\`),
                PRIMARY KEY (\`id\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            CREATE TABLE \`clasificaciones\` (
                \`id\` int NOT NULL AUTO_INCREMENT,
                \`nombre\` varchar(120) NOT NULL,
                \`tipo\` enum ('aprovechable', 'no_aprovechable', 'peligroso') NOT NULL,
                \`descripcion\` varchar(255) NULL,
                \`recipiente_defecto_id\` int NULL,
                \`orden\` smallint NOT NULL DEFAULT '0',
                \`activo\` tinyint NOT NULL DEFAULT 1,
                INDEX \`IDX_5eaac07b7e2cccfdc5074138b3\` (\`tipo\`),
                UNIQUE INDEX \`IDX_2cb406e643f68a3e926fd7abd6\` (\`nombre\`),
                PRIMARY KEY (\`id\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            CREATE TABLE \`usuarios\` (
                \`id\` int NOT NULL AUTO_INCREMENT,
                \`usuario\` varchar(50) NOT NULL,
                \`nombre\` varchar(120) NOT NULL,
                \`documento\` varchar(20) NULL,
                \`correo\` varchar(120) NULL,
                \`cargo_id\` int NULL,
                \`perfil\` enum ('administrador', 'responsable', 'consulta') NOT NULL,
                \`password_hash\` char(60) NOT NULL,
                \`firma_ruta\` varchar(255) NULL,
                \`firma_fecha\` datetime NULL,
                \`activo\` tinyint NOT NULL DEFAULT 1,
                \`debe_cambiar_password\` tinyint NOT NULL DEFAULT 1,
                \`version_token\` int NOT NULL DEFAULT '0',
                \`ultimo_ingreso\` datetime NULL,
                \`creado_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
                \`actualizado_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
                UNIQUE INDEX \`IDX_0790a401b9d234fa921e9aa177\` (\`usuario\`),
                PRIMARY KEY (\`id\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            CREATE TABLE \`sesiones\` (
                \`id\` char(36) NOT NULL,
                \`usuario_id\` int NOT NULL,
                \`familia\` char(36) NOT NULL,
                \`token_hash\` char(64) NOT NULL,
                \`expira_en\` datetime NOT NULL,
                \`ultimo_uso_en\` datetime NOT NULL,
                \`revocada_en\` datetime NULL,
                \`reemplazada_por\` char(36) NULL,
                \`ip\` varchar(45) NULL,
                \`dispositivo\` varchar(255) NULL,
                \`creado_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
                INDEX \`IDX_2fa55bb53759fd34fcb205fd52\` (\`familia\`),
                INDEX \`IDX_d92d49c87d38068c6c9e06f8e8\` (\`usuario_id\`, \`revocada_en\`),
                PRIMARY KEY (\`id\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            CREATE TABLE \`intentos_ingreso\` (
                \`id\` bigint NOT NULL AUTO_INCREMENT,
                \`usuario\` varchar(50) NOT NULL,
                \`ip\` varchar(45) NOT NULL,
                \`exitoso\` tinyint NOT NULL,
                \`fecha\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
                INDEX \`IDX_2e9d6506dc1e64bdbc559cddc9\` (\`usuario\`, \`ip\`, \`fecha\`),
                PRIMARY KEY (\`id\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            CREATE TABLE \`auditoria\` (
                \`id\` bigint NOT NULL AUTO_INCREMENT,
                \`usuario_id\` int NULL,
                \`usuario_nombre\` varchar(120) NULL,
                \`accion\` varchar(60) NOT NULL,
                \`entidad\` varchar(60) NULL,
                \`entidad_id\` varchar(60) NULL,
                \`detalle\` json NULL,
                \`ip\` varchar(45) NULL,
                \`dispositivo\` varchar(255) NULL,
                \`fecha\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
                INDEX \`IDX_e3351946be53c7cd3286ed4c49\` (\`usuario_id\`),
                INDEX \`IDX_62a254509c59e01993bd425323\` (\`accion\`),
                INDEX \`IDX_b92ed16d3033415d97c5113d0d\` (\`fecha\`),
                PRIMARY KEY (\`id\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            CREATE TABLE \`parametros\` (
                \`clave\` varchar(80) NOT NULL,
                \`valor\` json NOT NULL,
                \`actualizado_por_id\` int NULL,
                \`actualizado_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
                PRIMARY KEY (\`clave\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            CREATE TABLE \`consecutivos\` (
                \`nombre\` varchar(40) NOT NULL,
                \`valor\` int UNSIGNED NOT NULL DEFAULT '0',
                PRIMARY KEY (\`nombre\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            CREATE TABLE \`registros\` (
                \`id\` int NOT NULL AUTO_INCREMENT,
                \`uuid\` char(36) NOT NULL,
                \`consecutivo\` int UNSIGNED NOT NULL,
                \`sede_id\` int NULL,
                \`responsable_id\` int NOT NULL,
                \`responsable_nombre\` varchar(120) NOT NULL,
                \`responsable_cargo\` varchar(100) NULL,
                \`fecha_registro\` datetime NOT NULL,
                \`observaciones\` text NULL,
                \`estado\` enum ('activo', 'anulado') NOT NULL DEFAULT 'activo',
                \`latitud\` decimal(10, 7) NULL,
                \`longitud\` decimal(10, 7) NULL,
                \`precision_m\` int NULL,
                \`firma_ruta\` varchar(255) NULL,
                \`firma_fecha\` datetime NULL,
                \`firma_hash\` char(64) NULL,
                \`receptor_nombre\` varchar(120) NULL,
                \`receptor_documento\` varchar(20) NULL,
                \`receptor_entidad\` varchar(120) NULL,
                \`receptor_firma_ruta\` varchar(255) NULL,
                \`receptor_firma_fecha\` datetime NULL,
                \`anulado_motivo\` varchar(255) NULL,
                \`anulado_por_id\` int NULL,
                \`anulado_en\` datetime NULL,
                \`es_prueba\` tinyint NOT NULL DEFAULT 0,
                \`creado_sin_conexion\` tinyint NOT NULL DEFAULT 0,
                \`dispositivo\` varchar(255) NULL,
                \`creado_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
                \`actualizado_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
                INDEX \`IDX_903f66692245ccd308c342a57c\` (\`sede_id\`),
                INDEX \`IDX_c939001a40af941d894c5c2791\` (\`responsable_id\`),
                INDEX \`IDX_bb1c61c43bdc19bdd0e52b9ce4\` (\`fecha_registro\`, \`estado\`),
                UNIQUE INDEX \`IDX_b0249aeeaf11f97d1c0a5f2d9e\` (\`uuid\`),
                UNIQUE INDEX \`IDX_f33d57b3c385b0bda29584ab18\` (\`consecutivo\`),
                PRIMARY KEY (\`id\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            CREATE TABLE \`registro_detalles\` (
                \`id\` int NOT NULL AUTO_INCREMENT,
                \`registro_id\` int NOT NULL,
                \`clasificacion_id\` int NOT NULL,
                \`recipiente_id\` int NOT NULL,
                \`fecha_pesada\` date NOT NULL,
                \`peso_kg\` decimal(10, 2) NOT NULL,
                \`responsable_id\` int NOT NULL,
                \`firma_ruta\` varchar(255) NULL,
                \`orden\` smallint NOT NULL DEFAULT '0',
                INDEX \`IDX_2e5d2250df1dbef052c0afd036\` (\`recipiente_id\`),
                INDEX \`IDX_e1c008d834330447a702a2f794\` (\`fecha_pesada\`, \`clasificacion_id\`),
                PRIMARY KEY (\`id\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            CREATE TABLE \`registro_fotos\` (
                \`id\` int NOT NULL AUTO_INCREMENT,
                \`registro_id\` int NOT NULL,
                \`ruta\` varchar(255) NOT NULL,
                \`miniatura_ruta\` varchar(255) NOT NULL,
                \`mime\` varchar(40) NOT NULL,
                \`tamano_bytes\` int UNSIGNED NOT NULL,
                \`ancho\` smallint UNSIGNED NOT NULL,
                \`alto\` smallint UNSIGNED NOT NULL,
                \`sha256\` char(64) NOT NULL,
                \`orden\` smallint NOT NULL DEFAULT '0',
                \`creado_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
                PRIMARY KEY (\`id\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            ALTER TABLE \`clasificaciones\`
            ADD CONSTRAINT \`FK_26b79991ebfa2cf42642bd5cfbf\` FOREIGN KEY (\`recipiente_defecto_id\`) REFERENCES \`recipientes\`(\`id\`) ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE \`usuarios\`
            ADD CONSTRAINT \`FK_0e8771a09d24b01c412de06f675\` FOREIGN KEY (\`cargo_id\`) REFERENCES \`cargos\`(\`id\`) ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE \`sesiones\`
            ADD CONSTRAINT \`FK_be14eb22d2e8fbf2ca6c3fe0d56\` FOREIGN KEY (\`usuario_id\`) REFERENCES \`usuarios\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE \`registros\`
            ADD CONSTRAINT \`FK_903f66692245ccd308c342a57c2\` FOREIGN KEY (\`sede_id\`) REFERENCES \`sedes\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE \`registros\`
            ADD CONSTRAINT \`FK_c939001a40af941d894c5c2791f\` FOREIGN KEY (\`responsable_id\`) REFERENCES \`usuarios\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE \`registro_detalles\`
            ADD CONSTRAINT \`FK_3eec24645c8b8bf8015a4d47e21\` FOREIGN KEY (\`registro_id\`) REFERENCES \`registros\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE \`registro_detalles\`
            ADD CONSTRAINT \`FK_c54853519e7f7d0413abbdcc664\` FOREIGN KEY (\`clasificacion_id\`) REFERENCES \`clasificaciones\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE \`registro_detalles\`
            ADD CONSTRAINT \`FK_2e5d2250df1dbef052c0afd0365\` FOREIGN KEY (\`recipiente_id\`) REFERENCES \`recipientes\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE \`registro_detalles\`
            ADD CONSTRAINT \`FK_2a9c0620e8ad73482b394570f04\` FOREIGN KEY (\`responsable_id\`) REFERENCES \`usuarios\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE \`registro_fotos\`
            ADD CONSTRAINT \`FK_94a26a0806cf7b5aaa591bc7a59\` FOREIGN KEY (\`registro_id\`) REFERENCES \`registros\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE \`registro_fotos\` DROP FOREIGN KEY \`FK_94a26a0806cf7b5aaa591bc7a59\`
        `);
        await queryRunner.query(`
            ALTER TABLE \`registro_detalles\` DROP FOREIGN KEY \`FK_2a9c0620e8ad73482b394570f04\`
        `);
        await queryRunner.query(`
            ALTER TABLE \`registro_detalles\` DROP FOREIGN KEY \`FK_2e5d2250df1dbef052c0afd0365\`
        `);
        await queryRunner.query(`
            ALTER TABLE \`registro_detalles\` DROP FOREIGN KEY \`FK_c54853519e7f7d0413abbdcc664\`
        `);
        await queryRunner.query(`
            ALTER TABLE \`registro_detalles\` DROP FOREIGN KEY \`FK_3eec24645c8b8bf8015a4d47e21\`
        `);
        await queryRunner.query(`
            ALTER TABLE \`registros\` DROP FOREIGN KEY \`FK_c939001a40af941d894c5c2791f\`
        `);
        await queryRunner.query(`
            ALTER TABLE \`registros\` DROP FOREIGN KEY \`FK_903f66692245ccd308c342a57c2\`
        `);
        await queryRunner.query(`
            ALTER TABLE \`sesiones\` DROP FOREIGN KEY \`FK_be14eb22d2e8fbf2ca6c3fe0d56\`
        `);
        await queryRunner.query(`
            ALTER TABLE \`usuarios\` DROP FOREIGN KEY \`FK_0e8771a09d24b01c412de06f675\`
        `);
        await queryRunner.query(`
            ALTER TABLE \`clasificaciones\` DROP FOREIGN KEY \`FK_26b79991ebfa2cf42642bd5cfbf\`
        `);
        await queryRunner.query(`
            DROP TABLE \`registro_fotos\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_e1c008d834330447a702a2f794\` ON \`registro_detalles\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_2e5d2250df1dbef052c0afd036\` ON \`registro_detalles\`
        `);
        await queryRunner.query(`
            DROP TABLE \`registro_detalles\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_f33d57b3c385b0bda29584ab18\` ON \`registros\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_b0249aeeaf11f97d1c0a5f2d9e\` ON \`registros\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_bb1c61c43bdc19bdd0e52b9ce4\` ON \`registros\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_c939001a40af941d894c5c2791\` ON \`registros\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_903f66692245ccd308c342a57c\` ON \`registros\`
        `);
        await queryRunner.query(`
            DROP TABLE \`registros\`
        `);
        await queryRunner.query(`
            DROP TABLE \`consecutivos\`
        `);
        await queryRunner.query(`
            DROP TABLE \`parametros\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_b92ed16d3033415d97c5113d0d\` ON \`auditoria\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_62a254509c59e01993bd425323\` ON \`auditoria\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_e3351946be53c7cd3286ed4c49\` ON \`auditoria\`
        `);
        await queryRunner.query(`
            DROP TABLE \`auditoria\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_2e9d6506dc1e64bdbc559cddc9\` ON \`intentos_ingreso\`
        `);
        await queryRunner.query(`
            DROP TABLE \`intentos_ingreso\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_d92d49c87d38068c6c9e06f8e8\` ON \`sesiones\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_2fa55bb53759fd34fcb205fd52\` ON \`sesiones\`
        `);
        await queryRunner.query(`
            DROP TABLE \`sesiones\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_0790a401b9d234fa921e9aa177\` ON \`usuarios\`
        `);
        await queryRunner.query(`
            DROP TABLE \`usuarios\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_2cb406e643f68a3e926fd7abd6\` ON \`clasificaciones\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_5eaac07b7e2cccfdc5074138b3\` ON \`clasificaciones\`
        `);
        await queryRunner.query(`
            DROP TABLE \`clasificaciones\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_ecb19d817654639faa0e486cad\` ON \`recipientes\`
        `);
        await queryRunner.query(`
            DROP TABLE \`recipientes\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_518e95904db7c26167b8c71986\` ON \`sedes\`
        `);
        await queryRunner.query(`
            DROP TABLE \`sedes\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_ec179d4a07a589f661cdb02bdd\` ON \`cargos\`
        `);
        await queryRunner.query(`
            DROP TABLE \`cargos\`
        `);
    }

}
