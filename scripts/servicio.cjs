// Instala o quita la aplicación como servicio de Windows: arranca sola con el equipo, sin ventanas de
// consola, y se reinicia sola si se detiene por un error.
//
//   npm run servicio:instalar      (pide permiso de administrador)
//   npm run servicio:quitar
//   npm run servicio:reiniciar
//
// Requisito: compilar antes con `npm run build`. Los registros (logs) quedan en scripts/daemon/.
const path = require('node:path');
const fs = require('node:fs');
const { Service } = require('node-windows');

const raiz = path.resolve(__dirname, '..');
const programa = path.join(raiz, 'api', 'dist', 'main.js');
const accion = process.argv[2];

const servicio = new Service({
  name: 'ControlMateriales',
  description: 'Control de Recolección de Materiales (API y aplicación web, puerto 3101).',
  script: programa,
  workingDirectory: raiz,
  // Reinicio automático con espera creciente si la app se cae (p. ej. la base aún no arranca).
  wait: 5,
  grow: 0.5,
  maxRestarts: 50,
  env: [{ name: 'NODE_ENV', value: 'production' }],
});

servicio.on('install', () => {
  console.log('Servicio instalado. Iniciando…');
  servicio.start();
});
servicio.on('alreadyinstalled', () => console.log('El servicio ya estaba instalado. Para actualizarlo: npm run servicio:reiniciar'));
servicio.on('start', () => console.log('Servicio en marcha: http://localhost:3101'));
servicio.on('uninstall', () => console.log('Servicio quitado.'));
servicio.on('stop', () => console.log('Servicio detenido.'));
servicio.on('error', (e) => console.error('Error del servicio:', e));

if (accion === 'instalar') {
  if (!fs.existsSync(programa)) {
    console.error(`No existe ${programa}. Compile primero con: npm run build`);
    process.exit(1);
  }
  servicio.install();
} else if (accion === 'quitar') {
  servicio.uninstall();
} else if (accion === 'reiniciar') {
  servicio.restart();
} else {
  console.log('Uso: node scripts/servicio.cjs instalar | quitar | reiniciar');
  process.exit(1);
}
