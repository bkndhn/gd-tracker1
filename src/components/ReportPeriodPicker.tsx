import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { todayIST } from '@/lib/reportPeriod';
import { useId } from 'react';
export function ReportPeriodPicker({days, from, to, onChange}: {days:number; from:string; to:string; onChange:(days:number,from:string,to:string)=>void}) {
  const id=useId(); const today=todayIST();
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {[7,30,90].map(n=><Button key={n} size="sm" className="min-h-11 rounded-full" variant={!from && days===n?'default':'outline'} onClick={()=>onChange(n,'','')}>{n} days</Button>)}
      <Button size="sm" className="min-h-11 rounded-full" variant={from?'default':'outline'} onClick={()=>onChange(days,new Date(Date.now()-(days-1)*86400000+330*60000).toISOString().slice(0,10),today)}>Custom dates</Button>
    </div>
    {from && <div className="grid grid-cols-2 gap-3 max-w-md">
      <div><Label htmlFor={`${id}-from`}>From date</Label><Input id={`${id}-from`} type="date" value={from} max={to || today} className="min-h-11" onChange={e=>{if(e.target.value)onChange(days,e.target.value,to);}}/></div>
      <div><Label htmlFor={`${id}-to`}>To date</Label><Input id={`${id}-to`} type="date" value={to} min={from} max={today} className="min-h-11" onChange={e=>{if(e.target.value)onChange(days,from,e.target.value);}}/></div>
    </div>}
  </div>;
}
