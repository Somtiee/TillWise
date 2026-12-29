/**
 * Whether a business's documents may be sent to Pinecone so that they can be found by meaning. The same rule as for AI
 * answers: nothing of a real business leaves TILLWISE until its own owner has read what happens to it and said yes.
 */
import type { Business } from "@/core/context";

export const SEARCH_TERMS = {
  /** What a yes is stored as. Change it when the points below change in substance. */
  id: "pinecone-1",
  points: [
    "The words of your documents, with supplier and customer names, are sent to Pinecone, a search company in the United States.",
    "Pinecone turns them into numbers that stand for their meaning and keeps the numbers, with the kind and date of each document. TILLWISE asks it not to keep the words.",
    "Searching still works without it, by names, numbers and exact words.",
    "You can switch it off at any time. TILLWISE then tells Pinecone to delete what it holds for this business.",
  ],
  agree: "I understand this, and I may share what is in these documents this way.",
} as const;

export const mayIndex = ({ isDemo, preferences }: Pick<Business, "isDemo" | "preferences">) =>
  isDemo ? preferences.documentSearch !== "off" : preferences.documentSearch === SEARCH_TERMS.id;
