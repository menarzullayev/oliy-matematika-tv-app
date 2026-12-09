import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  getBottomButton,
  getSettingsButton,
  getCloudStorage,
  setHapticsEnabled,
  isHapticsEnabled,
  haptic,
} from "../src/telegram.ts";

const noop = () => {};
function webApp(version: string, over: Record<string, unknown> = {}) {
  return {
    initData: "query_id=x&hash=y",
    version,
    isVersionAtLeast: (v: string) => {
      const a = version.split(".").map(Number);
      const b = v.split(".").map(Number);
      return a[0] > b[0] || (a[0] === b[0] && a[1] >= b[1]);
    },
    MainButton: {
      show: noop,
      hide: noop,
      onClick: noop,
      offClick: noop,
      setText: noop,
      enable: noop,
      disable: noop,
      showProgress: noop,
      hideProgress: noop,
    },
    SettingsButton: { show: noop, hide: noop, onClick: noop, offClick: noop },
    CloudStorage: { setItem: noop, getItem: noop, removeItem: noop, getKeys: noop },
    ...over,
  };
}
function install(w: unknown) {
  (globalThis as unknown as { window: unknown }).window = {
    Telegram: w === undefined ? undefined : { WebApp: w },
  };
}

beforeEach(() => install(undefined));

test("feature detection: everything unavailable outside Telegram", () => {
  assert.equal(getBottomButton(), undefined);
  assert.equal(getSettingsButton(), undefined);
  assert.equal(getCloudStorage(), undefined);
});

test("feature detection: plain browser with the web-app script but empty initData -> fallback", () => {
  install(webApp("9.0", { initData: "" }));
  assert.equal(getBottomButton(), undefined);
  assert.equal(getCloudStorage(), undefined);
  assert.equal(getSettingsButton(), undefined);
});

test("feature detection: version gates (CloudStorage 6.9, SettingsButton 7.0, MainButton 6.0)", () => {
  install(webApp("6.2"));
  assert.ok(getBottomButton());
  assert.equal(getCloudStorage(), undefined);
  assert.equal(getSettingsButton(), undefined);
  install(webApp("6.9"));
  assert.ok(getCloudStorage());
  assert.equal(getSettingsButton(), undefined);
  install(webApp("7.0"));
  assert.ok(getSettingsButton());
});

test("feature detection: missing isVersionAtLeast or throwing check -> unavailable", () => {
  install(webApp("9.0", { isVersionAtLeast: undefined }));
  assert.equal(getBottomButton(), undefined);
  install(
    webApp("9.0", {
      isVersionAtLeast: () => {
        throw new Error("boom");
      },
    }),
  );
  assert.equal(getCloudStorage(), undefined);
});

test("feature detection: malformed MainButton (no onClick) -> fallback", () => {
  install(webApp("9.0", { MainButton: { show: noop } }));
  assert.equal(getBottomButton(), undefined);
});

test("haptics preference gates HapticFeedback calls", () => {
  let n = 0;
  install(
    webApp("9.0", {
      HapticFeedback: {
        impactOccurred: () => n++,
        notificationOccurred: () => n++,
        selectionChanged: () => n++,
      },
    }),
  );
  setHapticsEnabled(true);
  haptic("light");
  assert.equal(n, 1);
  setHapticsEnabled(false);
  assert.equal(isHapticsEnabled(), false);
  haptic("light");
  haptic("success");
  assert.equal(n, 1);
  setHapticsEnabled(true);
});
