// Tests laufen standardmäßig auf Deutsch, unabhängig von der Sprache der Entwicklungsmaschine
// (jsdom und neuere Node-Versionen melden "en-US"). Einzelne Tests überschreiben den Wert bei Bedarf.
const nav: object | undefined = (globalThis as { navigator?: object }).navigator;
if (nav) {
  try {
    Object.defineProperty(nav, 'language', { value: 'de-DE', configurable: true });
    Object.defineProperty(nav, 'languages', { value: ['de-DE', 'de'], configurable: true });
  } catch {
    Object.defineProperty(globalThis, 'navigator', {
      value: { language: 'de-DE', languages: ['de-DE', 'de'] },
      configurable: true,
    });
  }
} else {
  Object.defineProperty(globalThis, 'navigator', {
    value: { language: 'de-DE', languages: ['de-DE', 'de'] },
    configurable: true,
  });
}
