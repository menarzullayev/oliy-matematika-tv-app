import { useEffect, useRef, useState } from "react";
import { getBottomButton } from "./telegram";

export interface BottomButtonOpts {
  text: string;
  /** false hides the native button (e.g. while a modal/tutorial is open) */
  visible?: boolean;
  /** false -> disabled (invalid state or request in flight) */
  enabled?: boolean;
  /** show Telegram's loading spinner on the button (also blocks taps) */
  progress?: boolean;
  onClick: () => void;
}

/**
 * Drives Telegram's native bottom main button. Returns `true` when the native button is in
 * charge, so the screen must NOT render its own in-page primary button (never show both);
 * returns `false` when unavailable (old client / plain browser) and the in-page fallback shows.
 *
 * Colors are intentionally NOT overridden: Telegram paints the button with the live
 * themeParams (button_color / button_text_color) and follows theme switches by itself.
 * Safe areas are handled by the client: it reserves the bottom bar (incl. home-indicator inset).
 * Cleanup (unmount): offClick + hideProgress + hide.
 */
export function useBottomButton(opts: BottomButtonOpts): boolean {
  const [btn] = useState(() => getBottomButton());
  const latest = useRef(opts);
  latest.current = opts;
  const { text, visible = true, enabled = true, progress = false } = opts;

  useEffect(() => {
    if (!btn) return;
    const handler = () => {
      const o = latest.current;
      // double-tap / stale-state guard, independent of Telegram's own disabled state
      if (o.visible === false || o.enabled === false || o.progress) return;
      o.onClick();
    };
    btn.onClick(handler);
    return () => {
      try {
        btn.offClick(handler);
        btn.hideProgress();
        btn.hide();
      } catch {
        /* client went away */
      }
    };
  }, [btn]);

  useEffect(() => {
    if (!btn) return;
    try {
      btn.setText(text);
      if (progress) btn.showProgress(false);
      else btn.hideProgress();
      // applied AFTER progress so the final state is deterministic across clients
      if (enabled && !progress) btn.enable();
      else btn.disable();
      if (visible) btn.show();
      else btn.hide();
    } catch {
      /* best-effort UI */
    }
  }, [btn, text, visible, enabled, progress]);

  return !!btn;
}
