export function openCookieSettingsModal(): void {
  window.dispatchEvent(new CustomEvent('unbrekt:open-cookie-settings'));
}
