# indic-misheard-terms

Find the words in a speech-to-text transcript that are probably mis-hearings of terms from
your own glossary, tuned on Assamese and Hindi (Bengali-Assamese and Devanagari scripts).
Small, dependency-free TypeScript.

[![CI](https://github.com/Kaamchor-Solutions/indic-misheard-terms/actions/workflows/ci.yml/badge.svg)](https://github.com/Kaamchor-Solutions/indic-misheard-terms/actions/workflows/ci.yml)

## The problem

A speech-to-text engine hears a regional accent and writes a near-spelling of a word your
business uses every day. It drops a vowel sign, so the Assamese গুদাম ("warehouse") comes
out as গুদম, and the speaker's own suffix is still stuck on the end: গুদমটো. The
translation step then has nothing to hold on to.

If you keep a short glossary of the terms that matter (pinned by a person who knows the
work), you can spot these near-spellings yourself, cheaply and locally, and tell the
translation model: "the transcript says গুদমটো; this is probably গুদাম, which means
warehouse." That is all this package does.

## Install

```sh
npm install indic-misheard-terms
```

ESM only, with TypeScript types.

## Usage

```ts
import { findGlossaryNearMisses } from "indic-misheard-terms";

const glossary = [
  { sourceTerm: "গুদাম", englishTerm: "warehouse" },
  { sourceTerm: "চাউল", englishTerm: "rice" },
];

findGlossaryNearMisses("গুদমটো পৰীক্ষা কৰক", glossary, { maxMatches: 8 });
// [{ sourceTerm: "গুদাম", englishTerm: "warehouse", heardAs: "গুদমটো" }]
```

Then add the result to your translation prompt as a hint, for example:
`Possible mis-hearings: "গুদমটো" may be "গুদাম" (warehouse).`

## How it decides

- **A hint, never a rewrite.** The function returns suggestions. It never changes the
  transcript, and it is meant to feed a translation prompt where the model weighs the hint
  against the real text and can ignore it. A wrong match therefore makes the hint useless
  rather than silently corrupting what the person said.
- **Approximate substring match.** Assamese and Hindi add suffixes freely, so whole-word
  equality would miss গুদমটো for গুদাম. The match finds the best-fitting stretch inside each
  word (Sellers' edit-distance variant), then quotes the whole word, never a fragment.
- **Code points, not grapheme clusters.** Text is NFC-normalized and compared one Unicode
  code point at a time. Grapheme segmentation looks more correct for Indic scripts, but it
  folds the vowel signs and other combining marks into their base letters, and those marks
  are exactly what separates one word from another. At grapheme level ট্ৰাক ("truck") is
  two units, so one edit is already half the word. At code-point level a mis-hearing sits
  near 0.20 of the term's length and an unrelated word near 1.00.
- **Two guards on distance.** At most 2 edits, and at most 0.34 of the term's length. The
  ratio does most of the work: measured on real Assamese and Hindi pairs, a mis-heard word
  sits at 0.20 to 0.25 of the term's length and an unrelated word at 1.00 to 1.25. The
  absolute cap stops a long term from collecting edits just because it has room for them.
  পানি is one edit from পানী ("water") and is flagged.
- **A real shorter word is left alone.** If the glossary term literally contains the
  candidate word, the candidate is a real word, not a mis-hearing. হাত means "hand"; it is
  not a mis-hearing of হাতী ("elephant"), even though they are one edit apart. The test is
  containment, not length, because a dropped vowel sign also shortens a word (চউল for চাউল
  still matches).
- **Already present means no hint.** If the term appears exactly anywhere in the transcript,
  inflected or not (গুদামত, গুদামটো), there is nothing to add.
- **Short terms are skipped.** A term under four code points is not fuzzy-matched; one edit
  is already a third of it.
- **Numbers and punctuation never match.** A candidate must contain a letter. Numbers are the
  most valuable content in an operations transcript; nudging one is a hazard.
- **Deterministic.** Results are sorted by distance, then glossary order, and capped at
  `maxMatches`.

## Examples from the tests

| Transcript | Glossary term | Result |
| --- | --- | --- |
| গুদমটো পৰীক্ষা কৰক | গুদাম (warehouse) | hint, heard as গুদমটো |
| গুদামটো পৰীক্ষা কৰক | গুদাম (warehouse) | nothing: already present |
| পানি আনক | পানী (water) | hint, heard as পানি |
| পানীৰ পাইপ | পানী (water) | nothing: পানীৰ is পানী plus a suffix, already present |
| चवल की बोरी गिनो | चावल (rice) | hint, heard as चवल |
| হাত ধুই লওক | হাতী (elephant) | nothing: হাত is a real word the term contains |
| চউল কিনি আনক | চাউল (rice) | hint, heard as চউল |
| কই আছে | কল (tap) | nothing: term shorter than four code points |
| ১২৩৫ ,,,, ---- | ১২৩৪ (code 1234) | nothing: no letters |

## API

```ts
type GlossaryExample = { sourceTerm: string; englishTerm: string };
type GlossaryNearMiss = { sourceTerm: string; englishTerm: string; heardAs: string };

function findGlossaryNearMisses(
  transcript: string,
  glossary: readonly GlossaryExample[],
  options: { maxMatches: number },
): GlossaryNearMiss[];
```

A multi-word term (for example গুদাম ঘৰ) is compared against runs of the same number of words.
`maxMatches: 0`, an empty glossary, or a blank transcript return `[]`.

## What it does not do

- It does not transcribe or translate. Bring your own speech-to-text and translation.
- It does not correct the transcript. Use the result as a hint only.
- The thresholds were measured on Assamese and Hindi pairs. Other scripts may work but were
  not measured.
- It is quadratic in term length times transcript length per term; it is meant for a short
  transcript and a glossary of tens of terms, not a dictionary.

## Development

```sh
npm ci
npm test        # type check and vitest
npm run build   # emits dist/
```

This code was first written for VoxOps, a Telegram voice-note operations tool where staff
speak instructions in Assamese, Hindi, or English and the instructions are transcribed,
translated, and sent to the right person as tasks.

## Licence

MIT. See [LICENSE](LICENSE).

## Who builds this

Built by [Kaamchor](https://bekaamchor.com/?utm_source=github&utm_medium=readme&utm_campaign=indic-misheard-terms),
a small team that connects the tools a business already uses to AI, with a person keeping the
final say. If this looks like a problem you have,
[book a free 30-minute call](https://bekaamchor.com/contact?utm_source=github&utm_medium=readme&utm_campaign=indic-misheard-terms)
or write to [hello@bekaamchor.com](mailto:hello@bekaamchor.com).
More: [demos](https://github.com/Kaamchor-Solutions/demos) ·
[all Kaamchor repos](https://github.com/Kaamchor-Solutions).
