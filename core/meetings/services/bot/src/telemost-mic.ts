import type { Page } from '@vexa/remote-browser';
type Frame = ReturnType<Page['mainFrame']>;

/** Enforce the requested state only when Telemost exposes exactly one unambiguous control. */
export async function setTelemostMic(frame: Frame, enabled: boolean): Promise<boolean> {
  const state = async (): Promise<'on' | 'off' | 'unknown'> => {
    const on = frame.locator('[data-testid="turn-off-mic-button"]');
    const off = frame.locator('[data-testid="turn-on-mic-button"]');
    const [onCount, offCount] = await Promise.all([on.count(), off.count()]);
    if (onCount > 1 || offCount > 1) return 'unknown';
    const [onVisible, offVisible] = await Promise.all([
      onCount === 1 && on.first().isVisible(), offCount === 1 && off.first().isVisible(),
    ]);
    if (onVisible === offVisible) return 'unknown';
    return onVisible ? 'on' : 'off';
  };
  try {
    const target = enabled ? 'on' : 'off';
    const current = await state();
    if (current === target) return true;
    if (current === 'unknown') return false;
    const button = frame.locator(current === 'on'
      ? '[data-testid="turn-off-mic-button"]' : '[data-testid="turn-on-mic-button"]').first();
    if (!await button.isEnabled()) return false;
    await button.click({timeout: 2000});
    for (let i = 0; i < 10; i++) {
      if (await state() === target) return true;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  } catch { /* Missing, covered or detached controls do not establish state. */ }
  return false;
}
