import type { TtsPlayback } from './tts-playback.js';

/** Serialize Telemost mic transitions and invalidate work belonging to older utterances. */
export function createTelemostSpeakController(
  setMic: (on: boolean) => Promise<boolean>,
  tts: TtsPlayback,
  log: (message: string) => void = () => {},
): { speak(text: string, voice?: string): Promise<void>; stop(): Promise<void> } {
  let generation = 0;
  let micQueue: Promise<void> = Promise.resolve();
  const mic = (on: boolean, owner: number): Promise<boolean> => {
    const result = micQueue.then(async () => {
      if (owner !== generation) return false;
      try { return await setMic(on); } catch { return false; }
    });
    micQueue = result.then(() => {}, () => {});
    return result;
  };
  const mute = async (owner: number): Promise<boolean> => {
    const muted = await mic(false, owner);
    if (!muted && owner === generation) log('microphone mute could not be verified');
    return muted;
  };
  return {
    async speak(text: string, voice?: string): Promise<void> {
      const owner = ++generation;
      tts.stop();
      const muted = await mute(owner);
      if (owner !== generation || !muted) return;
      const opened = await mic(true, owner);
      if (owner !== generation) return;
      if (!opened) {
        tts.stop();
        log('microphone state could not be verified');
        await mute(owner);
        return;
      }
      try {
        await tts.speak(text, voice);
      } catch {
        if (owner === generation) log('tts failed');
      } finally {
        if (owner === generation) {
          tts.stop();
          await mute(owner);
        }
      }
    },
    async stop(): Promise<void> {
      const owner = ++generation;
      tts.stop();
      await mute(owner);
    },
  };
}
