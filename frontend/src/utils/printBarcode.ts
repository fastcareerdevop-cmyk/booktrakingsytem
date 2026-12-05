// Compensate for ink spread while keeping the barcode's module pitch intact.
export function preparePrintBarcode(svg: SVGSVGElement) {
  const bars = Array.from(svg.querySelectorAll('g rect'));
  const moduleWidth = Math.min(...bars.map((bar) => Number(bar.getAttribute('width'))));
  const viewBox = svg.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  if (!Number.isFinite(moduleWidth) || moduleWidth <= 0 || viewBox?.length !== 4 || !viewBox.every(Number.isFinite)) return;

  const reduction = moduleWidth * 0.15;
  for (const bar of bars) {
    bar.setAttribute('x', String(Number(bar.getAttribute('x')) + reduction / 2));
    bar.setAttribute('width', String(Number(bar.getAttribute('width')) - reduction));
  }

  // Add a full Code 128 quiet zone on each side, including on shaded table rows.
  const [x, y, width, height] = viewBox;
  const padding = moduleWidth * 10;
  svg.setAttribute('viewBox', [x - padding, y, width + padding * 2, height].join(' '));
  const background = svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'rect');
  background.setAttribute('x', String(x - padding));
  background.setAttribute('y', String(y));
  background.setAttribute('width', String(width + padding * 2));
  background.setAttribute('height', String(height));
  background.setAttribute('fill', '#fff');
  svg.prepend(background);
}
