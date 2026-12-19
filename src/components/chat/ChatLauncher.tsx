import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { CustomerInbox } from './CustomerInbox';
import { useAuth } from '@/hooks/useAuth';
import { TeamChat } from './TeamChat';
import { VisitReplyInbox } from './VisitReplies';

/** Floating chat button so shop staff, warehouse and admins can open team chat from any page. */
export function ChatLauncher() {
  const { profile } = useAuth();
  const [open, setOpen] = useState(false);
  return (
    <>
      {!open && <Button onClick={() => setOpen(true)} size="icon" aria-label="Open team chat"
        className="fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] lg:bottom-6 z-40 h-14 w-14 rounded-full shadow-lg">
        <MessageCircle className="h-6 w-6" />
      </Button>}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full sm:max-w-xl p-2 pt-10">
          <SheetHeader className="sr-only"><SheetTitle>Team chat</SheetTitle></SheetHeader>
          {open && <Tabs defaultValue="team" className="h-full overflow-y-auto pb-6"><TabsList className="w-full h-auto mb-4"><TabsTrigger value="team" className="flex-1 min-h-11">Team chat</TabsTrigger>{profile?.role !== 'warehouse' && <TabsTrigger value="customers" className="flex-1 min-h-11">Customers</TabsTrigger>}{profile?.role !== 'warehouse' && <TabsTrigger value="visits" className="flex-1 min-h-11">Visit replies</TabsTrigger>}</TabsList><TabsContent value="team"><TeamChat compact /></TabsContent><TabsContent value="customers"><CustomerInbox /></TabsContent><TabsContent value="visits"><VisitReplyInbox /></TabsContent></Tabs>}
        </SheetContent>
      </Sheet>
    </>
  );
}
