import { Global, Injectable, Module } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Parametro } from '../../entities/index.js';

/** Lectura y escritura de la tabla `parametros` (configuración sin tocar el código fuente). */
@Injectable()
export class ParametrosService {
  constructor(@InjectRepository(Parametro) private readonly repo: Repository<Parametro>) {}

  async obtener<T>(clave: string, porDefecto: T): Promise<T> {
    const fila = await this.repo.findOneBy({ clave });
    if (!fila) return porDefecto;
    // Mezcla con los valores por defecto para tolerar claves nuevas agregadas en versiones posteriores.
    if (porDefecto && typeof porDefecto === 'object' && !Array.isArray(porDefecto)) {
      return { ...porDefecto, ...(fila.valor as object) } as T;
    }
    return fila.valor as T;
  }

  async guardar(clave: string, valor: object, usuarioId: number | null) {
    await this.repo.upsert({ clave, valor, actualizadoPorId: usuarioId }, ['clave']);
  }
}

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Parametro])],
  providers: [ParametrosService],
  exports: [ParametrosService],
})
export class ParametrosModule {}
