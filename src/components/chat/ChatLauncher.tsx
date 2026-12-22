import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { CustomerInbox } from './CustomerInbox';
import { useAuth } from '@/hooks/useAuth';
import { OPEN_CUSTOMER_INBOX, useArrivalCount } from '@/hooks/useArrivalCount';
import { TeamChat } from './TeamChat';
import { VisitReplyInbox } from './VisitReplies';

/** Floating chat button so shop staff, warehouse and admins can open team chat from any page. */
export function ChatLauncher() {
  const { profile } = useAuth();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('team');
  const arrivals = useArrivalCount();
  const seesCustomers = !!profile && profile.role !== 'warehouse';

  useEffect(() => {
    if (!seesCustomers) return;
    const show = () => { setTab('customers'); setOpen(true); };
    window.addEventListener(OPEN_CUSTOMER_INBOX, show);
    return () => window.removeEventListener(OPEN_CUSTOMER_INBOX, show);
  }, [seesCustomers]);

  const badge = arrivals > 99 ? '99+' : String(arrivals);
  return (
    <>
      {!open && <Button onClick={() => setOpen(true)} size="icon"
        aria-label={arrivals ? `Open team chat, ${arrivals} waiting customers to follow up` : 'Open team chat'}
        className="fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] lg:bottom-6 z-40 h-14 w-14 rounded-full shadow-lg">
        <MessageCircle className="h-6 w-6" />
        {arrivals > 0 && <span className="absolute -right-1 -top-1 flex h-6 min-w-6 items-center justify-center rounded-full bg-destructive px-1.5 text-xs font-bold text-destructive-foreground">{badge}</span>}
      </Button>}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full sm:max-w-xl p-2 pt-10">
          <SheetHeader className="sr-only"><SheetTitle>Team chat</SheetTitle></SheetHeader>
          {open && <Tabs value={tab} onValueChange={setTab} className="h-full overflow-y-auto pb-6">
            <TabsList className="w-full h-auto mb-4">
              <TabsTrigger value="team" className="flex-1 min-h-11">Team chat</TabsTrigger>
              {seesCustomers && <TabsTrigger value="customers" className="flex-1 min-h-11 gap-1.5">Customers
                {arrivals > 0 && <span className="rounded-full bg-destructive px-1.5 text-xs font-bold text-destructive-foreground">{badge}</span>}
              </TabsTrigger>}
              {seesCustomers && <TabsTrigger value="visits" className="flex-1 min-h-11">Visit replies</TabsTrigger>}
            </TabsList>
            <TabsContent value="team"><TeamChat compact /></TabsContent>
            <TabsContent value="customers"><CustomerInbox /></TabsContent>
            <TabsContent value="visits"><VisitReplyInbox /></TabsContent>
          </Tabs>}
        </SheetContent>
      </Sheet>
    </>
  );
}
