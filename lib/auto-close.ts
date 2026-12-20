const STAY_EVENTS = ['keydown', 'pointermove', 'pointerdown'] as const;

/** Closes the popup a second after Save, unless a key or the pointer moves first: then `stay` runs instead. */
export function closeAfterSave(
  page: EventTarget,
  { close, stay, delayMs = 1000 }: { close: () => void; stay: () => void; delayMs?: number },
): void {
  const listen = new AbortController();
  const timer = setTimeout(() => {
    listen.abort();
    close();
  }, delayMs);
  const stayOpen = () => {
    clearTimeout(timer);
    listen.abort();
    stay();
  };
  for (const type of STAY_EVENTS) {
    page.addEventListener(type, stayOpen, { signal: listen.signal, capture: true });
  }
}
