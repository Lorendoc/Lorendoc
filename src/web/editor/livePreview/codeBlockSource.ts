import { StateEffect, StateField } from "@codemirror/state";

/** When set to a fence `from` position, the fenced code shows raw markdown. */
export const requestCodeSourceEffect = StateEffect.define<number | null>();

export const codeSourceField = StateField.define<number | null>({
  create() {
    return null;
  },
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(requestCodeSourceEffect)) {
        return effect.value;
      }
    }
    if (transaction.docChanged) {
      return null;
    }
    return value;
  },
});
