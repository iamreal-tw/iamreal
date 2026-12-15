// Which browsers get the phone screen (src/ui/phone-or-tablet.ts): phones and tablets are sent to the app
// or a computer, computers with a touch screen still get the card reader (#1359).
import assert from "node:assert/strict";
import { test } from "node:test";
import { isPhoneOrTablet } from "../src/ui/phone-or-tablet.ts";

const LINUX_CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

test("a Linux laptop with a touch screen and a touchpad is a computer", () => {
  assert.equal(isPhoneOrTablet({ userAgent: LINUX_CHROME, platform: "Linux x86_64", maxTouchPoints: 10, finePointer: true }), false);
});

test("an Android tablet in desktop mode, with only its touch screen, is a tablet", () => {
  assert.equal(isPhoneOrTablet({ userAgent: LINUX_CHROME, platform: "Linux x86_64", maxTouchPoints: 5, finePointer: false }), true);
});

test("a Linux computer without a touch screen is a computer", () => {
  assert.equal(isPhoneOrTablet({ userAgent: LINUX_CHROME, platform: "Linux x86_64", maxTouchPoints: 0, finePointer: true }), false);
});

test("an iPad in desktop mode is a tablet, with a trackpad too", () => {
  const ipad = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
  assert.equal(isPhoneOrTablet({ userAgent: ipad, platform: "MacIntel", maxTouchPoints: 5, finePointer: false }), true);
  assert.equal(isPhoneOrTablet({ userAgent: ipad, platform: "MacIntel", maxTouchPoints: 5, finePointer: true }), true);
});

test("a Mac is a computer", () => {
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
  assert.equal(isPhoneOrTablet({ userAgent: mac, platform: "MacIntel", maxTouchPoints: 0, finePointer: true }), false);
});

test("a phone is a phone, with a mouse too", () => {
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1";
  const android = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
  assert.equal(isPhoneOrTablet({ userAgent: iphone, platform: "iPhone", maxTouchPoints: 5, finePointer: false }), true);
  assert.equal(isPhoneOrTablet({ userAgent: android, platform: "Linux aarch64", maxTouchPoints: 5, finePointer: true }), true);
});
