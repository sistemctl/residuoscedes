import { Controller, Get, Module } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Cargo, Clasificacion, Recipiente, Sede } from '../../entities/index.js';
import { ConfigRegistroService } from './config-registro.service.js';

/**
 * Catálogos activos y parámetros del registro, para los formularios
 * (y para la copia local del modo sin conexión).
 * La administración de catálogos (crear/editar) llega en la fase de Configuración.
 */
@Controller('catalogos')
class CatalogosController {
  constructor(
    @InjectRepository(Cargo) private readonly cargos: Repository<Cargo>,
    @InjectRepository(Sede) private readonly sedes: Repository<Sede>,
    @InjectRepository(Recipiente) private readonly recipientes: Repository<Recipiente>,
    @InjectRepository(Clasificacion) private readonly clasificaciones: Repository<Clasificacion>,
    private readonly configRegistro: ConfigRegistroService,
  ) {}

  @Get()
  async todos() {
    const [cargos, sedes, recipientes, clasificaciones, parametrosRegistro] = await Promise.all([
      this.cargos.find({ where: { activo: true }, order: { nombre: 'ASC' } }),
      this.sedes.find({ where: { activo: true }, order: { nombre: 'ASC' } }),
      this.recipientes.find({ where: { activo: true }, order: { orden: 'ASC', nombre: 'ASC' } }),
      this.clasificaciones.find({ where: { activo: true }, order: { orden: 'ASC', nombre: 'ASC' } }),
      this.configRegistro.obtener(),
    ]);
    return { cargos, sedes, recipientes, clasificaciones, parametrosRegistro };
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Cargo, Sede, Recipiente, Clasificacion])],
  controllers: [CatalogosController],
  providers: [ConfigRegistroService],
  exports: [ConfigRegistroService],
})
export class CatalogosModule {}
