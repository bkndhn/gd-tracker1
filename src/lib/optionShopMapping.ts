export interface OptionShopLink { custom_field_option_id: string; shop_id: string }
/** An unmapped option is shared; a mapped option belongs only to its selected shops. */
export function optionAvailable(optionId: string, shopId: string | null | undefined, links: OptionShopLink[]): boolean {
  const mapped = links.filter(l => l.custom_field_option_id === optionId);
  return mapped.length === 0 || (!!shopId && mapped.some(l => l.shop_id === shopId));
}
export function optionsForShop<T extends {id:string}>(options: Record<string,T[]>, shop: string | null | undefined, links: OptionShopLink[]): Record<string,T[]> {
  return Object.fromEntries(Object.entries(options).map(([key,rows])=>[key,rows.filter(o=>optionAvailable(o.id,shop,links))]));
}
