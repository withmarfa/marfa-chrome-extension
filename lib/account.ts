/** The letter in the account's round badge. */
export function initialOf(name: string): string {
  const [first] = Array.from(name.trim());
  return first ? first.toLocaleUpperCase() : '?';
}

export function disconnectedNote(confirmed: boolean): string {
  return confirmed
    ? 'Disconnected. Your Marfa no longer lets Marfa for Chrome in.'
    : 'Disconnected from this browser. Your Marfa couldn’t be reached, so remove Marfa for Chrome from its apps too.';
}
