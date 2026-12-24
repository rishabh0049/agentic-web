/** Save text the page made as a file on the visitor's device. */
export function download(name: string, text: string, type = 'application/json'): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

/** The address a calendar app subscribes to. */
export const subscribeUrl = (calendarUrl: string) => calendarUrl.replace(/^https?:/, 'webcal:');
