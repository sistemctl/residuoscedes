import { MigrationInterface, QueryRunner } from "typeorm";

export class Respaldos1764270000000 implements MigrationInterface {
    name = 'Respaldos1764270000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE \`respaldos\` (
                \`id\` int NOT NULL AUTO_INCREMENT,
                \`tipo\` enum ('automatico', 'manual') NOT NULL,
                \`nombre_archivo\` varchar(120) NOT NULL,
                \`tamano_bytes\` bigint UNSIGNED NOT NULL DEFAULT '0',
                \`sha256\` char(64) NULL,
                \`tablas\` int NOT NULL DEFAULT '0',
                \`filas\` int NOT NULL DEFAULT '0',
                \`duracion_ms\` int NULL,
                \`exitoso\` tinyint NOT NULL DEFAULT 1,
                \`mensaje\` varchar(500) NULL,
                \`creado_por_id\` int NULL,
                \`creado_en\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
                INDEX \`IDX_3ffe939c0af5e7eda38b85563e\` (\`creado_en\`),
                PRIMARY KEY (\`id\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            CREATE TABLE \`respaldo_partes\` (
                \`id\` int NOT NULL AUTO_INCREMENT,
                \`respaldo_id\` int NOT NULL,
                \`orden\` int NOT NULL,
                \`datos\` longblob NOT NULL,
                UNIQUE INDEX \`IDX_9809e2320bb875466a7fbfe121\` (\`respaldo_id\`, \`orden\`),
                PRIMARY KEY (\`id\`)
            ) ENGINE = InnoDB
        `);
        await queryRunner.query(`
            ALTER TABLE \`respaldo_partes\`
            ADD CONSTRAINT \`FK_5bcad7195e230a01c16a62d828b\` FOREIGN KEY (\`respaldo_id\`) REFERENCES \`respaldos\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE \`respaldo_partes\` DROP FOREIGN KEY \`FK_5bcad7195e230a01c16a62d828b\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_9809e2320bb875466a7fbfe121\` ON \`respaldo_partes\`
        `);
        await queryRunner.query(`
            DROP TABLE \`respaldo_partes\`
        `);
        await queryRunner.query(`
            DROP INDEX \`IDX_3ffe939c0af5e7eda38b85563e\` ON \`respaldos\`
        `);
        await queryRunner.query(`
            DROP TABLE \`respaldos\`
        `);
    }

}
