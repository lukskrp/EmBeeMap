// First-run coach flags: tiny localStorage markers, editor-only, never exported.
// Drives the checklist's "first room in 3 steps" card. All access is no-throw
// (private mode, headless tests) — unreadable just means "not done yet".
const read = (key: string): boolean => {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};

const write = (key: string): void => {
  try {
    localStorage.setItem(key, "1");
  } catch {
    /* settings just don't stick */
  }
};

/** A brick was dropped at least once (set inside placeBrick). */
export const hasDroppedBrick = (): boolean => read("emmeemap.droppedBrick");
export const markDroppedBrick = (): void => write("emmeemap.droppedBrick");

/** The gizmo or corner handles moved something at least once. */
export const hasMovedOnce = (): boolean => read("emmeemap.movedOnce");
export const markMovedOnce = (): void => write("emmeemap.movedOnce");

/** The first-run card was dismissed (or completed). */
export const isOnboarded = (): boolean => read("emmeemap.onboarded");
export const markOnboarded = (): void => write("emmeemap.onboarded");

/** The one-time "brick placed — Ctrl+Z undoes" toast was shown. */
export const hasSeenBrickToast = (): boolean => read("emmeemap.brickToast");
export const markSeenBrickToast = (): void => write("emmeemap.brickToast");

/** The sim was started at least once (sticky — survives restores). */
export const hasPlayedOnce = (): boolean => read("emmeemap.playedOnce");
export const markPlayedOnce = (): void => write("emmeemap.playedOnce");
