// A single product can contain a whole comma-separated bundle of books.
// For multiple products, pair parallel lists once, in spreadsheet order.
export function splitImportCodes(products: string, books: string) {
  const productCodes = products.split(/,|\r?\n/).map(code => code.trim()).filter(Boolean);
  const bookGroups = books.split(/\r?\n/).map(group => group.trim());
  if (productCodes.length <= 1) {
    return { productCodes: productCodes.length ? productCodes : [''], bookGroups };
  }

  if (!books.trim()) return { productCodes, bookGroups: [] };
  const groups = bookGroups.length === 1
    ? books.split(',').map(code => code.trim()).filter(Boolean)
    : bookGroups;
  return {
    productCodes,
    bookGroups: groups,
    error: groups.length !== productCodes.length
      ? 'Provide one book code per product in order, or use one line of book codes per product.'
      : undefined,
  };
}
