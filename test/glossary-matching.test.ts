import { describe, expect, it } from "vitest";
import { findGlossaryNearMisses } from "../src/index.js";

const WAREHOUSE = { sourceTerm: "গুদাম", englishTerm: "warehouse" };
const MACHINE = { sourceTerm: "মেচিন", englishTerm: "machine" };
const RICE = { sourceTerm: "চাউল", englishTerm: "rice" };
const WATER = { sourceTerm: "পানী", englishTerm: "water" };
const TRUCK = { sourceTerm: "ট্ৰাক", englishTerm: "truck" };

function match(transcript: string, glossary = [WAREHOUSE], maxMatches = 8) {
  return findGlossaryNearMisses(transcript, glossary, { maxMatches });
}

describe("glossary near-miss matching", () => {
  it("catches a mis-heard term inside an inflected word", () => {
    // The motivating case: speech recognition dropped a vowel sign, and Assamese suffixed
    // the definitive classifier, so neither exact nor whole-token matching would see it.
    expect(match("গুদমটো পৰীক্ষা কৰক")).toEqual([
      { sourceTerm: "গুদাম", englishTerm: "warehouse", heardAs: "গুদমটো" },
    ]);
  });

  it("stays silent when the term is already present, however it is inflected", () => {
    // Distance 0. The glossary block lists the term verbatim, so a hint adds only noise.
    expect(match("গুদামটো পৰীক্ষা কৰক")).toEqual([]);
    expect(match("গুদামত চাউল আছে")).toEqual([]);
    expect(match("গুদাম")).toEqual([]);
  });

  it("does not fire on an unrelated transcript", () => {
    const glossary = [WAREHOUSE, MACHINE, RICE, WATER, TRUCK];
    expect(match("আজি ৰাতিপুৱা অফিচলৈ আহিবা আৰু ৰিপৰ্ট দিবা", glossary)).toEqual([]);
  });

  it("separates a mis-hearing from a merely similar word by ratio, not absolute distance", () => {
    // পানী sits two edits from this transcript — inside the absolute cap, outside the
    // ratio. Both guards are load-bearing; neither is redundant.
    const transcript = "পানীৰ পাইপ";
    expect(match(transcript, [WATER])).toEqual([]);
    expect(match("পানি আনক", [WATER])).toEqual([
      { sourceTerm: "পানী", englishTerm: "water", heardAs: "পানি" },
    ]);
  });

  it("handles Hindi the same way", () => {
    const rice = { sourceTerm: "चावल", englishTerm: "rice" };
    expect(match("चवल की बोरी गिनो", [rice])).toEqual([
      { sourceTerm: "चावल", englishTerm: "rice", heardAs: "चवल" },
    ]);
    expect(match("गोदाम बंद करो", [rice])).toEqual([]);
  });

  it("refuses to hint when the transcript says a real, shorter word the term contains", () => {
    // হাতী (elephant) against a transcript saying হাত (hand). One edit apart, and hinting
    // "hand likely means elephant" would be worse than saying nothing. The guard is
    // containment, not length: a mis-hearing that drops a vowel sign also shortens the word.
    const elephant = { sourceTerm: "হাতী", englishTerm: "elephant" };
    expect(match("হাত ধুই লওক", [elephant])).toEqual([]);
  });

  it("refuses to hint when a term was pinned in an inflected form the transcript states plainly", () => {
    const inflected = { sourceTerm: "চাউলৰ", englishTerm: "of rice" };
    expect(match("চাউল আনক", [inflected])).toEqual([]);
  });

  it("quotes the single mis-heard word, not the neighbours a wider window spans", () => {
    // A dropped vowel sign leaves the token shorter than the term, so the only candidate
    // that survives must still be the word itself rather than the phrase containing it.
    const rice = { sourceTerm: "চাউল", englishTerm: "rice" };
    expect(match("চউল কিনি আনক", [rice])).toEqual([
      { sourceTerm: "চাউল", englishTerm: "rice", heardAs: "চউল" },
    ]);
  });

  it("refuses to fuzzy-match a term shorter than four code points", () => {
    // One edit on a three-code-point term is a third of it, which collides with everything.
    const short = { sourceTerm: "কল", englishTerm: "tap" };
    expect(match("কই আছে", [short])).toEqual([]);
  });

  it("treats decomposed and composed spellings identically", () => {
    const decomposed = "গুদমটো পৰীক্ষা কৰক".normalize("NFD");
    expect(match(decomposed)).toEqual(match("গুদমটো পৰীক্ষা কৰক".normalize("NFC")));
    expect(match(decomposed)).toHaveLength(1);
  });

  it("quotes a whole token rather than the matched fragment", () => {
    const [hit] = match("বৰগুদমটোত সোমাওক");
    // The window covers only part of the compound; the hint must still name a real word.
    expect(hit.heardAs).toBe("বৰগুদমটোত");
  });

  it("never matches digits or punctuation", () => {
    const numeric = { sourceTerm: "১২৩৪", englishTerm: "code 1234" };
    expect(match("১২৩৫ ,,,, ----", [numeric])).toEqual([]);
  });

  it("returns nothing when disabled, empty, or blank", () => {
    expect(match("গুদমটো পৰীক্ষা কৰক", [WAREHOUSE], 0)).toEqual([]);
    expect(match("গুদমটো পৰীক্ষা কৰক", [])).toEqual([]);
    expect(match("   ", [WAREHOUSE])).toEqual([]);
  });

  it("caps results, closest first, and is deterministic", () => {
    const transcript = "গুদমটো আৰু মেছিনটো চাউলৰ বাবে";
    const glossary = [WAREHOUSE, MACHINE, RICE];
    const capped = findGlossaryNearMisses(transcript, glossary, { maxMatches: 1 });

    expect(capped).toHaveLength(1);
    // Both survivors sit at distance 1, so glossary order breaks the tie the same way twice.
    expect(findGlossaryNearMisses(transcript, glossary, { maxMatches: 8 }))
      .toEqual(findGlossaryNearMisses(transcript, glossary, { maxMatches: 8 }));
    expect(match(transcript, glossary).map((hit) => hit.sourceTerm)).toEqual(["গুদাম", "মেচিন"]);
  });

  it("matches a multi-word term across the space", () => {
    const term = { sourceTerm: "গুদাম ঘৰ", englishTerm: "warehouse building" };
    const [hit] = match("গুদাম ঘর চাফা কৰক", [term]);
    expect(hit).toMatchObject({ sourceTerm: "গুদাম ঘৰ", englishTerm: "warehouse building" });
  });
});
