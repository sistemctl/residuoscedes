// pdfmake 0.3 no publica tipos: lo mínimo que usa la API.
declare module 'pdfmake' {
  const pdfmake: {
    setFonts(fuentes: Record<string, Record<string, string>>): void;
    setUrlAccessPolicy(politica: (url: string) => boolean): void;
    setLocalAccessPolicy(politica: (ruta: string) => boolean): void;
    createPdf(documento: unknown): { getBuffer(): Promise<Buffer> };
  };
  export default pdfmake;
}
