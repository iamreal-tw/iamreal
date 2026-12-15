/** What the browser says about the device, read in main.ts. */
export interface DeviceSignals {
  userAgent: string;
  /** `navigator.platform`. */
  platform: string;
  /** `navigator.maxTouchPoints`. */
  maxTouchPoints: number;
  /** A mouse or a touchpad is there: `(any-pointer: fine)`. */
  finePointer: boolean;
}

/**
 * A phone or a tablet: the page sends it to the app or a computer, since a proof made in its browser can
 * stop halfway. iPadOS and Chrome on Android can send desktop user agents: an iPad says it is a Mac, and
 * Chrome in Android's desktop mode says it is Linux, in its platform hints too. A Mac has no touch screen,
 * so a Mac with touch points is an iPad. A Linux computer can have a touch screen, so a Linux browser with
 * touch points is a tablet only without a mouse or a touchpad (#1359). An Android tablet in desktop mode with
 * a touchpad keyboard or a mouse is taken for a computer: there it stops at step 2, where the component
 * cannot be found, before any proof is made.
 */
export function onPhoneOrTablet(d: DeviceSignals): boolean {
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(d.userAgent)) return true;
  if (d.maxTouchPoints <= 1) return false;
  if (d.platform === "MacIntel") return true;
  return /\bLinux\b/i.test(d.userAgent) && !d.finePointer;
}
