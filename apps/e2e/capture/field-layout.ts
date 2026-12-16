// Runs inside the browser. Report geometry only, never field values.
export function measureFields() {
  const issues: string[] = [];
  const controls = Array.from(
    document.querySelectorAll<HTMLElement>(
      'input:not([type="hidden"], [type="file"]), select, textarea',
    ),
  ).filter((el) => el.getClientRects().length && !el.closest('.sr-only'));
  const name = (el: HTMLElement) => el.className || el.getAttribute('type') || el.tagName;
  for (const control of controls) {
    const box = control.getBoundingClientRect();
    const parent = control.parentElement;
    if (!parent || getComputedStyle(parent).display === 'inline') continue;
    const bounds = parent.getBoundingClientRect();
    if (
      box.left < bounds.left - 1 ||
      box.right > bounds.right + 1 ||
      box.top < bounds.top - 1 ||
      box.bottom > bounds.bottom + 1
    ) {
      issues.push(name(control) + ' exceeds ' + name(parent));
    }
    if (control.matches('.dc-field > .dc-input, .dc-select, .dc-autogrow-input')) {
      if (Math.abs(box.width - bounds.width) > 1) {
        issues.push(name(control) + ' does not fill its column');
      }
    }
  }
  for (const grid of document.querySelectorAll(
    '.field-pair, .dc-dossier-fields, .dc-scale-form-meta, .dc-accpi-meta, .dc-protocol-payment',
  )) {
    let previous: { cell: DOMRect; box: DOMRect } | undefined;
    for (const cell of grid.children) {
      const input = cell.querySelector('input, select');
      if (!input?.getClientRects().length) continue;
      const box = input.getBoundingClientRect();
      const bounds = cell.getBoundingClientRect();
      // Validation messages can move one cell without changing its row.
      if (previous && bounds.top < previous.cell.bottom - 1) {
        for (const edge of ['top', 'height', 'width'] as const) {
          if (Math.abs(box[edge] - previous.box[edge]) > 1) {
            issues.push(grid.className + ' has uneven ' + edge);
          }
        }
      }
      previous = { cell: bounds, box };
    }
  }
  return { fieldCount: controls.length, fieldIssues: issues };
}
