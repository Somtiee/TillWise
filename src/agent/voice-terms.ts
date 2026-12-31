/** What the owner is shown before letting a real business send recordings and briefing text to Deepgram. */
import type { Business } from "@/core/context";

export const VOICE_TERMS = {
  id: "deepgram-2",
  points: [
    "Spoken recordings (short, from the person at the till) are sent to Deepgram, a voice company in the United States, to be turned into text.",
    "The names of your products, your customers, your expense categories and, when the speaker may see them, your suppliers are sent with the recording to help it hear them. Nothing else about the business goes with it.",
    "TILLWISE asks Deepgram not to keep the audio or use it to train their models.",
    "Daily briefings read aloud are sent to Deepgram, as the text to read. The business name, people's names and amounts in that text will reach them.",
    "You can switch it off at any time. Typing words still works.",
  ],
  agree: "I understand this, and I may let TILLWISE send recordings and briefing text from this business to Deepgram.",
} as const;

export const maySendVoice = ({ isDemo, preferences }: Pick<Business, "isDemo" | "preferences">) =>
  isDemo ? preferences.voice !== "off" : preferences.voice === VOICE_TERMS.id;
