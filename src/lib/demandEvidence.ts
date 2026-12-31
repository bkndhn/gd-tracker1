import type {StockRequirement} from '@/hooks/useRequirements';
import type {VisitDemand,ShelfStock} from './purchaseHelp';
import {shortQuantity} from './purchaseHelp';
import {inReportPeriod, type ReportPeriod} from './reportPeriod';
export const isStockReason=(reason?:string)=>/no\s*stock|out\s*of\s*stock|low\s*stock|not\s*available|unavailable|stock\s*short|size\s*not|stock\s*out/i.test(reason||'');
export function buildDemandEvidence(visits:VisitDemand[],requests:StockRequirement[],stock:ShelfStock[],period:ReportPeriod){
 const norm=(s?:string|null)=>(s||'').trim().toLowerCase();
 const groups=new Map<string,{category:string;size:string;shop:string;visits:number;stockVisits:number;requests:number;unavailable:number;waiting:number;short:number;onHand:number;reasons:string[]}>();
 const group=(category:string|null,size:string,shop:string|null,shopName?:string|null)=>{const k=[norm(category),norm(size),shop||''].join('|');let g=groups.get(k);if(!g){g={category:category||'Uncategorised',size,shop:shopName||'Shop',visits:0,stockVisits:0,requests:0,unavailable:0,waiting:0,short:0,onHand:stock.filter(s=>norm(s.category)===norm(category)&&norm(s.size)===norm(size)).reduce((n,s)=>n+s.quantity,0),reasons:[]};groups.set(k,g);}return g;};
 for(const v of visits.filter(v=>inReportPeriod(v.created_at,period))){const g=group(v.category,v.size,v.shop_id,v.shop_name);g.visits++;if(isStockReason(v.reason))g.stockVisits++;if(v.reason&&!g.reasons.includes(v.reason))g.reasons.push(v.reason);}
 for(const r of requests.filter(r=>inReportPeriod(r.created_at,period))){const g=group(r.category,r.size,r.shop_id,r.shop_name);g.requests++;if(r.availability_status==='unavailable')g.unavailable++;g.short+=shortQuantity(r);if(['requested','packed','moved'].includes(r.status))g.waiting+=r.quantity;}
 return [...groups.values()].sort((a,b)=>(b.short+b.stockVisits)-(a.short+a.stockVisits));
}
