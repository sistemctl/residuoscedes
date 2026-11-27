import bcrypt from 'bcryptjs';

/** Costo de bcrypt (las pruebas usan uno bajo para ir rápido). */
const COSTO = Number(process.env.BCRYPT_COSTO ?? 11);

/** Hash ficticio: se compara contra él cuando el usuario no existe, para que el tiempo de respuesta no lo delate. */
const HASH_FICTICIO = bcrypt.hashSync('clave-inexistente-para-igualar-tiempos', COSTO);

/** Política del informe: mínimo 8 caracteres, con letras y números. bcrypt solo usa los primeros 72 bytes. */
export const REGLA_CLAVE = /^(?=.*[A-Za-zÁÉÍÓÚÑáéíóúñ])(?=.*\d).{8,64}$/;
export const MENSAJE_REGLA_CLAVE = 'La contraseña debe tener entre 8 y 64 caracteres, con letras y números';

export function cifrarClave(clave: string): Promise<string> {
  return bcrypt.hash(clave, COSTO);
}

/** Compara siempre contra un hash (el real o el ficticio). */
export async function verificarClave(clave: string, hash: string | null | undefined): Promise<boolean> {
  const ok = await bcrypt.compare(clave, hash ?? HASH_FICTICIO);
  return ok && !!hash;
}
