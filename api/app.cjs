// Punto de entrada para hostings con Phusion Passenger (cPanel "Setup Node.js App"), que cargan el
// archivo de inicio con require(): este archivo CommonJS carga la aplicación, que es un módulo ES.
import('./dist/main.js').catch((error) => {
  console.error('No se pudo iniciar la aplicación:', error);
  process.exit(1);
});
