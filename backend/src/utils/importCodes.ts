// Explicit books determine the items. Product metadata must never add copies.
export function splitImportCodes(products: string, books: string) {
  const productCodes = products.split(/,|\r?\n/).map(code => code.trim()).filter(Boolean);
  const bookGroups = books.split(/\r?\n/).map(group => group.trim()).filter(Boolean);
  if (productCodes.length > 1 && bookGroups.length === 1) {
    return { productCodes, bookGroups: books.split(',').map(code => code.trim()).filter(Boolean) };
  }
  return { productCodes, bookGroups };
}
