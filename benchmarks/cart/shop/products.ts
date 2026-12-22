export function productsInCategory<T extends { categories: string[] }>(
  products: T[], category: string,
) {
  return products.filter(product => product.categories.includes(category));
}
