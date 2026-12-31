/** Adds a "Try again" button after the message in `status`. The next message replaces both. */
export function offerRetry(status: HTMLElement, retry: () => void): void {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn btn--small';
  button.textContent = 'Try again';
  button.onclick = retry;
  status.append(' ', button);
}
