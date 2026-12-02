/** One pinned glossary term: the word as spoken, and the English it stands for. */
export type GlossaryExample = { sourceTerm: string; englishTerm: string };

/**
 * A pinned glossary term the transcript almost — but not exactly — contains, together with
 * the wording speech recognition actually produced.
 */
export type GlossaryNearMiss = {
  sourceTerm: string;
  englishTerm: string;
  heardAs: string;
};

/**
 * Below this many code points a term is too short to fuzzy-match safely: a single edit is
 * already a third of it, and short function words collide with everything.
 */
const MIN_TERM_CODE_POINTS = 4;
/** A long term must not accumulate edits just because it has room for them. */
const MAX_ABSOLUTE_DISTANCE = 2;
/**
 * The guard that actually does the work. Measured against real Assamese and Hindi pairs, a
 * mis-heard word sits at 0.20-0.25 of the term's length while an unrelated word sits at
 * 1.00-1.25, so a third is comfortably inside that gap.
 */
const MAX_DISTANCE_RATIO = 0.34;

/**
 * Finds pinned glossary terms that the transcript probably contains in mis-heard form.
 *
 * This exists so the accent case can be handled without paying a speech-to-text provider's
 * keyterm surcharge on every transcription. It never rewrites the transcript: the result is a hint
 * appended to the translation prompt, which the model weighs against the true text and can
 * ignore. A wrong match therefore degrades rather than silently corrupting the source.
 *
 * Comparison is over NFC-normalized **code points**, deliberately not grapheme clusters.
 * Grapheme segmentation looks more correct for Indic scripts, but it collapses exactly the
 * combining marks that distinguish these words: at grapheme granularity ট্ৰাক is two units,
 * where a single edit is already half the word. Code points keep mis-hearings near 0.20 and
 * unrelated words at 1.00. Do not "fix" this to Intl.Segmenter.
 */
export function findGlossaryNearMisses(
  transcript: string,
  glossary: readonly GlossaryExample[],
  options: { maxMatches: number },
): GlossaryNearMiss[] {
  if (options.maxMatches <= 0 || !glossary.length || !transcript.trim()) return [];
  const text = [...transcript.normalize("NFC")];
  if (!text.length) return [];

  const words = tokenize(text);
  const scored: Array<{ distance: number; order: number; match: GlossaryNearMiss }> = [];
  glossary.forEach((term, order) => {
    const needle = [...term.sourceTerm.normalize("NFC").trim()];
    if (needle.length < MIN_TERM_CODE_POINTS) return;

    const needleText = needle.join("");
    // A candidate spans at most as many words as the term itself. Letting a one-word term
    // reach across a space would quote its innocent neighbour: হাতী is one edit from
    // "হাত ধুই" as surely as from "হাত".
    const candidates = windowsOf(words, needle.join("").split(/\s+/).length);
    let best: { distance: number; heardAs: string } | null = null;
    let present = false;
    for (const candidate of candidates) {
      // If the term literally contains the candidate, the candidate is a real, shorter word
      // and the term is a longer one that merely starts the same way -- হাতী (elephant)
      // against a transcript saying হাত (hand), or a term pinned in an inflected form the
      // transcript states plainly. Refuse to guess between those.
      //
      // Note this is containment, not "shorter than": a mis-hearing that drops a vowel sign
      // also shortens the token (চবল for চাউল), and that case must still match.
      if (needleText.includes(candidate.text)) continue;
      const distance = bestWindow(needle, candidate.points);
      // Distance 0 means the term is already present, inflected or not: গুদামটো contains
      // গুদাম. The glossary block lists it verbatim, so a hint adds noise, not information.
      // Checked across the whole transcript, so one correct occurrence suppresses the term
      // even if another token nearly matches.
      if (distance === 0) { present = true; break; }
      // Shorter candidate wins a tie, so a hint quotes the single mis-heard word rather
      // than dragging in the neighbours a multi-word window happens to span.
      const better = !best
        || distance < best.distance
        || (distance === best.distance && candidate.text.length < best.heardAs.length);
      if (better) best = { distance, heardAs: candidate.text };
    }
    if (present || !best) return;

    if (best.distance > MAX_ABSOLUTE_DISTANCE) return;
    if (best.distance / needle.length > MAX_DISTANCE_RATIO) return;
    // A window of digits or punctuation is never a mis-heard term, and numbers are the
    // highest-value content in these transcripts -- nudging one is a hazard, not a help.
    if (!hasLetter(best.heardAs)) return;

    scored.push({
      distance: best.distance,
      order,
      match: { sourceTerm: term.sourceTerm, englishTerm: term.englishTerm, heardAs: best.heardAs },
    });
  });

  return scored
    .sort((left, right) => left.distance - right.distance || left.order - right.order)
    .slice(0, options.maxMatches)
    .map((entry) => entry.match);
}

/**
 * Sellers' approximate substring match: an edit-distance table whose first row stays zero,
 * so the result is the distance from the term to its best-matching *window* of the text
 * rather than to the whole of it.
 *
 * Whole-token equality would be useless here. Assamese and Hindi suffix heavily, so the
 * transcript carries গুদামটো where the glossary lists গুদাম; only a substring match sees
 * through the inflection.
 */
function bestWindow(needle: readonly string[], text: readonly string[]): number {
  let previous = new Array<number>(text.length + 1).fill(0);
  for (let row = 1; row <= needle.length; row++) {
    const current = new Array<number>(text.length + 1);
    current[0] = row;
    for (let column = 1; column <= text.length; column++) {
      current[column] = Math.min(
        previous[column] + 1,
        current[column - 1] + 1,
        previous[column - 1] + (needle[row - 1] === text[column - 1] ? 0 : 1),
      );
    }
    previous = current;
  }

  let distance = Infinity;
  for (let column = 0; column <= text.length; column++) {
    if (previous[column] < distance) distance = previous[column];
  }
  return distance;
}

/**
 * Whole words, stripped of edge punctuation. A hint may only ever quote these: matching
 * arbitrary spans of the raw transcript would let one name a fragment, teaching the model a
 * word boundary that does not exist.
 */
function tokenize(text: readonly string[]): string[] {
  return text.join("").split(/\s+/)
    .map((word) => word.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, ""))
    .filter(Boolean);
}

/** Every run of exactly `span` adjacent words. */
function windowsOf(words: readonly string[], span: number): Array<{ text: string; points: string[] }> {
  const width = Math.max(1, span);
  const windows: Array<{ text: string; points: string[] }> = [];
  for (let start = 0; start + width <= words.length; start++) {
    const joined = words.slice(start, start + width).join(" ");
    windows.push({ text: joined, points: [...joined] });
  }
  return windows;
}

function hasLetter(value: string): boolean {
  return /\p{L}/u.test(value);
}
