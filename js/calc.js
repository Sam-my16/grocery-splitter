// Calculator support for amount fields (see evaluateAmount in core.js).
// Phone number pads have no operators, so a shared row of operator buttons
// appears under the focused amount field. The result is shown as help text
// linked with aria-describedby (not announced on every keystroke), and the
// expression is replaced by its result when the field is left.
import { evaluateAmount, isAmountExpression } from './core.js';

const OPERATORS = [['+', '+', 'más'], ['−', '-', 'menos'], ['×', '*', 'por'], ['÷', '/', 'dividido'], ['%', '%', 'por ciento'], ['(', '(', 'abrir paréntesis'], [')', ')', 'cerrar paréntesis']];
let nextId = 0;
let keys;

function money(value) {
  return '$' + value.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// The value written back to the field: plain digits with a decimal comma, as people type them.
export function formatAmountInput(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace('.', ',');
}

function operatorKeys() {
  if (keys) return keys;
  keys = document.createElement('div');
  keys.className = 'calc-keys';
  keys.setAttribute('role', 'group');
  keys.setAttribute('aria-label', 'Operaciones');
  for (const [label, text, name] of OPERATORS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'assign-btn calc-key';
    button.textContent = label;
    button.setAttribute('aria-label', name);
    // Typed operators work from a keyboard; these buttons are for touch.
    button.tabIndex = -1;
    // Keep focus (and the on-screen keyboard) in the field.
    button.addEventListener('pointerdown', event => event.preventDefault());
    button.addEventListener('click', () => {
      const input = keys.target;
      if (!input) return;
      input.setRangeText(text, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
    keys.append(button);
  }
  return keys;
}

export function enhanceAmountInput(input) {
  const label = input.closest('label');
  const result = document.createElement('span');
  result.className = 'calc-result';
  result.id = `calc-result-${nextId++}`;
  // Hidden from the label's accessible name, still read as the field's description.
  result.setAttribute('aria-hidden', 'true');
  (label || input).append(result);
  input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), result.id].filter(Boolean).join(' '));

  const show = (text, invalid = false) => {
    result.textContent = text;
    result.classList.toggle('error-text', invalid);
    if (invalid) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };
  input.addEventListener('input', () => {
    // While typing: show the running result, never an error.
    const value = evaluateAmount(input.value);
    show(isAmountExpression(input.value) && Number.isFinite(value) ? `= ${money(value)}` : '');
  });
  input.addEventListener('change', () => {
    if (!isAmountExpression(input.value)) return;
    const value = evaluateAmount(input.value);
    if (!Number.isFinite(value)) { show('Revisá la cuenta: usá números con hasta dos decimales y + − × ÷ %.', true); return; }
    input.value = formatAmountInput(value);
    show('');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  input.addEventListener('focus', () => {
    const row = operatorKeys();
    clearTimeout(row.hideTimer);
    row.target = input;
    (label || input).after(row);
    row.hidden = false;
  });
  input.addEventListener('blur', () => {
    const row = operatorKeys();
    if (row.target !== input) return;
    // Hiding the row moves the content below it, so wait until the tap that
    // took focus away has finished; otherwise it lands on the wrong element.
    row.hideTimer = setTimeout(() => {
      if (row.target === input) { row.hidden = true; row.target = null; }
    }, 300);
  });
}
