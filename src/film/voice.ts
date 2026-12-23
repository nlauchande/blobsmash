/**
 * The browser's own voice, and only one that runs on this device. Some browsers
 * offer voices that send the text to a server; those would carry figures from
 * the file out of the browser, so they are never used.
 */
import type { Voice } from './player';

export interface VoiceInfo {
  name: string;
  lang: string;
  localService: boolean;
  default?: boolean;
}

export function pickVoice<T extends VoiceInfo>(voices: readonly T[], language = 'en'): T | undefined {
  // The film is written in English, so a voice for another language would mangle it.
  const usable = voices.filter((v) => v.localService === true && /^en\b/i.test(v.lang.replace('_', '-')));
  const tag = language.toLowerCase();
  return usable.find((v) => v.lang.replace('_', '-').toLowerCase() === tag) ?? usable.find((v) => v.default) ?? usable[0];
}

export function browserVoice(synth: SpeechSynthesis | undefined, language: string): Voice & { available: () => boolean } {
  let current: SpeechSynthesisUtterance | undefined;
  return {
    available: () => synth !== undefined && pickVoice(synth.getVoices(), language) !== undefined,
    say: (text, done) => {
      const voice = synth && pickVoice(synth.getVoices(), language);
      if (!synth || !voice) return done();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.onend = done;
      utterance.onerror = done;
      // Kept in a variable: some browsers drop the end event of one that is collected.
      current = utterance;
      synth.speak(utterance);
    },
    stop: () => {
      if (current) current.onend = current.onerror = null;
      current = undefined;
      synth?.cancel();
    },
  };
}
