export function matchingWarehouses(routes:{id:string;shops:string[];categories:string[]}[],shop:string,category:string):string[]{
 return routes.filter(w=>w.shops.includes(shop)&&w.categories.some(c=>c.trim().toLowerCase()===category.trim().toLowerCase())).map(w=>w.id);
}
