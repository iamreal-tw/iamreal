// The text-field exception to the keyboard focus ring (design/DESIGN.md).
// Shared components already draw the same border and halo with Tailwind.
const textInputs = `:is(
  input:not([type]), input[type="text"], input[type="email"], input[type="password"],
  input[type="search"], input[type="tel"], input[type="url"], input[type="number"]
)`;
const fields = `:is(${textInputs}, textarea, select):where(:not([data-slot]))`;

export const NON_TEXT_INPUT_FOCUS = `input:where(:not(${textInputs})):focus-visible`;

export const FIELD_CSS = `
${fields} {
  border: 1px solid var(--mute);
}

${fields}:focus {
  border-color: var(--ink);
  box-shadow: 0 0 0 3px var(--frame);
  outline: none;
}

@media (forced-colors: active) {
  ${fields}:focus {
    outline: 2px solid Highlight;
    outline-offset: 1px;
  }
}
`;
