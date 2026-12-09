// Russian typesetting: no hanging prepositions/conjunctions, no particles or dashes at the start of a line,
// numbers stay with their units. Pure string function: used at build time (vite.config.ts) and in the browser.
const NB = "\u00a0";

// prepositions, conjunctions and the negations bound to the next word
const SHORT = [
  "а", "в", "во", "и", "к", "ко", "о", "об", "обо", "с", "со", "у", "я",
  "на", "по", "за", "из", "от", "до", "не", "ни", "но", "да",
  "для", "без", "над", "под", "при", "про", "или",
].join("|");
const BEFORE = new RegExp(`(?<=^|[\\s(«„"'/>])(${SHORT})[ \\t\\n\\r]+(?=\\S|$)`, "giu");   // $: the next word starts after a tag
// particles bound to the previous word
const AFTER = /(?<=\S)[ \t\n\r]+(ли|ль|же|ж|бы|б)(?=[\s.,!?;:)»"]|$)/giu;
const DASH = /(?<=\S)[ \t\n\r]+([—–])/gu;
const UNIT = /(\d)[ \t\n\r]+(мм|см|м|г|кг|ч|мин|с|Вт|₽|%|°C|°|шт\.?)(?![\p{L}\d])/gu;
const THOUSANDS = /(\d)[ \t\n\r]+(?=\d{3}(?!\d))/gu;
const NUMBER_SIGN = /№[ \t\n\r]+/gu;

export function typo(text: string): string {
  return text
    .replace(BEFORE, `$1${NB}`)
    .replace(AFTER, `${NB}$1`)
    .replace(DASH, `${NB}$1`)
    .replace(THOUSANDS, `$1${NB}`)
    .replace(UNIT, `$1${NB}$2`)
    .replace(NUMBER_SIGN, `№${NB}`);
}

/** Applies `typo` to the text between tags of an HTML document, leaving tags, scripts and styles untouched. */
export function typoHtml(html: string): string {
  let raw = false;
  return html
    .split(/(<[^>]*>)/)
    .map((part) => {
      if (part.startsWith("<")) {
        if (/^<(script|style|textarea|pre)\b/i.test(part)) raw = true;
        else if (/^<\/(script|style|textarea|pre)>/i.test(part)) raw = false;
        return part;
      }
      return raw ? part : typo(part);
    })
    .join("");
}
