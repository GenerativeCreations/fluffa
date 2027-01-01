/** Straight-faced match-day nonsense. Chosen from the score, so every screen shows the same line. */
const QUIPS = {
  goal: [
    "Very Adorable Replay: goal stands, extremely cute.",
    "The keeper would like a word, and a biscuit.",
    "Scenes! Tails wagging in every row.",
    "Officials confirm: that was a good boy goal.",
    "Commentators have been asked to stop squealing.",
    "Somebody check on the net.",
  ],
  half: ["Half-time oranges have been buried for later.", "Fifteen minutes, or one very short nap.", "Belly rubs available in the tunnel."],
  kickoff: ["Paws clean, tails up.", "The ball is not a chew toy.", "Best sniffs exchanged by the captains."],
  full: ["Paws shaken, no biting.", "Shirts swapped, fur everywhere.", "The trophy has been licked clean."],
} as const;

export function momentQuip(kind: keyof typeof QUIPS, goals: number) {
  const lines = QUIPS[kind];
  return lines[(Math.max(0, Math.trunc(goals)) || 0) % lines.length];
}
