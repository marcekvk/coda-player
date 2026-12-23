/** Minimale DataTransfer-Attrappe für Drag-Tests (jsdom kennt keine). */
export function fakeDataTransfer() {
  const data = new Map<string, string>();
  return {
    effectAllowed: 'uninitialized',
    dropEffect: 'none',
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    get types() {
      return [...data.keys()];
    },
  };
}
