// Entry of the bundle: the window.tableGrammarCard registry (the version), the custom element and its entry in Home
// Assistant's card picker. Loading the file twice (two dashboards, a dev build) keeps the first element.

import { CARD_DESCRIPTION, CARD_TAG, CARD_TITLE, DOCUMENTATION_URL, GLOBAL_NAME, VERSION } from './names.ts';
import { TableGrammarCard } from './ui/card.ts';

/** window.tableGrammarCard: what other modules can read. */
interface Registry {
  version?: string;
}

/** An entry of Home Assistant's card picker. */
interface CustomCard {
  type: string;
  name: string;
  description: string;
  documentationURL: string;
}

const page = window as Window & { [GLOBAL_NAME]?: Registry; customCards?: CustomCard[] };

const registry = (page[GLOBAL_NAME] = page[GLOBAL_NAME] || {});
registry.version = VERSION;

if (!customElements.get(CARD_TAG)) customElements.define(CARD_TAG, TableGrammarCard);
page.customCards = page.customCards || [];
if (!page.customCards.some((k) => k.type === CARD_TAG)) {
  page.customCards.push({
    type: CARD_TAG,
    name: CARD_TITLE,
    description: CARD_DESCRIPTION,
    documentationURL: DOCUMENTATION_URL,
  });
}
