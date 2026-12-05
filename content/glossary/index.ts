/**
 * The glossary: the term list, the model, and what each language has registered.
 *
 * `content/index.ts` does not export this directory. The glossary is a tool
 * for translators and for `glossary.test.ts`; its forbidden variants are words
 * the site must not show, and they have no place in a bundle.
 */

import type { GlossaryException, GlossaryRegistry } from "./schema.js";
import { germanGlossary } from "./de.js";
import { spanishGlossary } from "./es.js";
import { estonianGlossary } from "./et.js";
import { frenchGlossary } from "./fr.js";
import { italianGlossary } from "./it.js";
import { dutchGlossary } from "./nl.js";
import { klingonGlossary } from "./tlh.js";

export * from "./terms.js";
export * from "./schema.js";

/**
 * Every rulebook language registers a sibling `<language>.ts` glossary here.
 * `glossary.test.ts` checks the rulebook text of each, and the site and legal
 * strings of each that is also an edition.
 */
export const glossaries: GlossaryRegistry = {
  de: germanGlossary, et: estonianGlossary, tlh: klingonGlossary,
  fr: frenchGlossary, es: spanishGlossary, it: italianGlossary, nl: dutchGlossary,
};

/**
 * The strings the check would fail and that stand as written. An entry that
 * no longer suppresses a failure fails the test, so the list cannot rot.
 */
export const glossaryExceptions: readonly GlossaryException[] = [
  {
    locale: "tlh",
    key: "legal.legalPrivacy.body[2].body[0]",
    term: "base",
    rule: "missing-term",
    reason:
      'The English "legal bases" refers to grounds for processing personal data, not the player\'s Base. Klingon uses "chut meqmey" for legal grounds.',
  },
  {
    locale: "tlh",
    key: "site.pages.pages[10].body[2].body[0]",
    term: "base",
    rule: "missing-term",
    reason: "The published page registry also carries the privacy page. Its legal bases are chut meqmey, not a player's Base.",
  },
  {
    locale: "de",
    key: "legal.legalPrivacy.body[2].body[0]",
    term: "base",
    rule: "missing-term",
    reason:
      'The English "legal bases" is the plural of "legal basis" under data protection law, and no player\'s Base is meant. The German says „Rechtsgrundlagen“, the regulation\'s own word.',
  },
  {
    locale: "de",
    key: "site.pages.pages[10].body[2].body[0]",
    term: "base",
    rule: "missing-term",
    reason: "The published page registry also carries the privacy page. Its legal bases are Rechtsgrundlagen, not a player's Base.",
  },
  {
    locale: "de",
    key: "rulebook.s04.f34",
    term: "scientificAchievement",
    rule: "missing-term",
    reason:
      "A callout on sheet 4 stands on a white pill of the artwork, here about 31 pt wide, and „Wissenschaftliche“ alone measures 35 pt at the callout's 5 pt. The callout keeps the noun, „Errungenschaften“. Its numeral 7 names the entry of the list beside the cards, which has the term in full.",
  },
  {
    locale: "et",
    key: "legal.legalImprint.description",
    term: "plepicGames",
    rule: "altered-as-printed",
    reason:
      'The approved page declines the name as Estonian spelling has it, "Plepic Gamesi taga", and the ending joins the last letter. The name itself is unchanged. New copy keeps the letters apart, as `docs/working/site-translation/et.md` says.',
  },
  {
    locale: "et",
    key: "legal.legalShipping.body[0].body[1]",
    term: "parcelMachine",
    rule: "missing-term",
    reason:
      'The approved page names the two delivery methods by the English labels of `content/interface.ts`, "Standard delivery" and "Omniva parcel machine". The second is a label quoted in English and not the glossary\'s pakiautomaat.',
  },
  {
    locale: "et",
    key: "legal.legalPrivacy.body[2].body[0]",
    term: "base",
    rule: "missing-term",
    reason:
      'The English "legal bases" is the plural of "legal basis" under data protection law, and no player\'s Base is meant. The Estonian says "Õiguslikud alused", the regulation\'s own word.',
  },
  {
    locale: "et",
    key: "site.pages.pages[6].description",
    term: "plepicGames",
    rule: "altered-as-printed",
    reason: 'The published page registry also carries the imprint. Its "Plepic Gamesi taga" is the approved page\'s declension, excepted above.',
  },
  {
    locale: "et",
    key: "site.pages.pages[8].body[0].body[1]",
    term: "parcelMachine",
    rule: "missing-term",
    reason: 'The published page registry also carries the shipping page. Its "Omniva parcel machine" is the label quoted in English, excepted above.',
  },
  {
    locale: "et",
    key: "site.pages.pages[10].body[2].body[0]",
    term: "base",
    rule: "missing-term",
    reason: "The published page registry also carries the privacy page. Its legal bases are õiguslikud alused, not a player's Base.",
  },
  {
    locale: "fr",
    key: "rulebook.s04.f27b",
    term: "mainAction",
    rule: "missing-term",
    reason:
      "A callout on sheet 4 stands on a white pill of the artwork, about 27 pt wide at the callout's 5 pt, and the term in full (« Actions principales ») measures about twice that. The callout keeps the noun, \"Actions\". Its numeral 6 names the entry of the list beside the cards, which has the term in full.",
  },
  {
    locale: "es",
    key: "rulebook.s04.f27b",
    term: "mainAction",
    rule: "missing-term",
    reason:
      "A callout on sheet 4 stands on a white pill of the artwork, about 27 pt wide at the callout's 5 pt, and the term in full («Acciones principales») measures about twice that. The callout keeps the noun, \"Acciones\". Its numeral 6 names the entry of the list beside the cards, which has the term in full.",
  },
  {
    locale: "it",
    key: "rulebook.s04.f27b",
    term: "mainAction",
    rule: "missing-term",
    reason:
      "A callout on sheet 4 stands on a white pill of the artwork, about 27 pt wide at the callout's 5 pt, and the term in full («Azioni principali») measures about twice that. The callout keeps the noun, \"Azioni\". Its numeral 6 names the entry of the list beside the cards, which has the term in full.",
  },
];
