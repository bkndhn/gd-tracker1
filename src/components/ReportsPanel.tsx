import { useState, useEffect, useMemo, useCallback, memo } from 'react';
import { VisitReplyButton } from '@/components/chat/VisitReplies';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ScrollArea } from '@/components/ui/scroll-area';
import { SavedViewsBar } from '@/components/SavedViewsBar';
import { ImageDisplay } from '@/components/ImageDisplay';
import { ImageThumbnail } from '@/components/ImageThumbnail';
import { VoiceNotePlayer } from '@/components/VoiceNotePlayer';
import { NoteViewerModal } from '@/components/NoteViewerModal';
import { Download, Filter, Calendar as CalendarIcon, FileText, Image, BarChart3, List, LayoutGrid, ChevronDown, Check, ArrowUpDown, ArrowUp, ArrowDown, FileSpreadsheet, Volume2, Trash2, AlertTriangle, Mail, Loader2, ClipboardList } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RequirementsReport } from '@/components/RequirementsReport';
import { useRequirements } from '@/hooks/useRequirements';
import { Checkbox } from '@/components/ui/checkbox';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { formatISTDate, formatISTDateTime, formatISTFileName } from '@/lib/dateUtils';
import { Database } from '@/types/database';
import * as XLSX from 'xlsx';
import { exportToPDFViaHTML, exportMultiSectionPDFViaHTML, makeImageCell, type CellContent } from '@/utils/htmlPdfExport';
import { useExportJobs } from '@/hooks/useExportJobs';
import { useFieldLabels } from '@/hooks/useFieldLabels';
import { AIInsightsPanel } from './AIInsightsPanel';
import { fetchCustomValueIndex, stdValue, stdOptions } from '@/hooks/useEntryCustomValues';
import { cacheGet, cacheSet } from '@/lib/offlineDb';
import { WhatsAppFollowUpButton } from '@/components/WhatsAppFollowUpButton';
import { CustomerProfileDialog } from '@/components/CustomerProfileDialog';

import { isValidPhone, type FollowUpContext } from '@/lib/whatsappFollowUp';
import { logAudit } from '@/utils/auditLog';

/** Snapshot of everything Reports needs, kept in IndexedDB for offline reads. */
const REPORTS_CACHE_KEY = 'reports:snapshot:server-masked-v2';
interface ReportsSnapshot {
  entries: any[];
  shops: any[];
  categoryOptions: string[];
  sizeOptions: string[];
  customerTypeOptions: string[];
  customFields: CustomFieldDef[];
}

interface CustomFieldDef {
  id: string;
  name: string;
  is_visible: boolean;
  is_mandatory?: boolean;
  display_order: number;
  field_type?: string;
}

type GoodsEntry = Database['public']['Tables']['goods_damaged_entries']['Row'] & {
  categories: { name: string };
  sizes: { size: string };
  shops: { name: string };
  customer_types?: { name: string };
  gd_entry_images: Array<{
    id: string;
    image_url: string;
    image_name?: string;
  }>;
  voice_note_url?: string | null;
  customFieldValues?: Record<string, string>; // fieldId -> value text
};

type Shop = Database['public']['Tables']['shops']['Row'];

interface ReportsPanelProps {
  defaultTab?: 'visits' | 'requirements';
}

/** Storage path of a saved file reference, without any link token. */
const storedFilePath = (url: string, bucket: string): string | null => {
  const raw = url.split(`/${bucket}/`)[1]?.split('?')[0];
  if (!raw) return null;
  try { return decodeURIComponent(raw); } catch { return raw; }
};

export const ReportsPanel = ({ defaultTab }: ReportsPanelProps = {}) => {
  const { user, profile, isAdmin, isManager, isSuperAdmin, adminId, userShopId } = useAuth();
  const effectiveAdminId = adminId || (profile as any)?.admin_id || profile?.id;
  const reportsCacheKey = `${REPORTS_CACHE_KEY}:${user?.id || 'none'}:${profile?.role || 'none'}:${effectiveAdminId || 'none'}`;
  const isWarehouse = (profile as any)?.role === 'warehouse';
  const initialTab = defaultTab || (isWarehouse ? 'requirements' : 'visits');
  const { isOnline, pendingCount } = useOfflineSync();
  const { labels } = useFieldLabels();
  const { startJob } = useExportJobs();
  const { requirements: stockReqs } = useRequirements();
  const [loading, setLoading] = useState(true);
  const [entries, setEntries] = useState<GoodsEntry[]>([]);
  const [filteredEntries, setFilteredEntries] = useState<GoodsEntry[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [categoryOptions, setCategoryOptions] = useState<string[]>([]);
  const [sizeOptions, setSizeOptions] = useState<string[]>([]);
  const [customerTypeOptions, setCustomerTypeOptions] = useState<string[]>([]);

  const [customFields, setCustomFields] = useState<CustomFieldDef[]>([]);

  // Filter states - default to "today"
  const [selectedShop, setSelectedShop] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedSize, setSelectedSize] = useState<string>('all');
  const [selectedCustomerType, setSelectedCustomerType] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('today');
  const [customDateFrom, setCustomDateFrom] = useState<Date>();
  const [customDateTo, setCustomDateTo] = useState<Date>();
  const [reporterSearch, setReporterSearch] = useState<string>('');
  const [viewMode, setViewMode] = useState<'table' | 'card'>('table');
  const [showFilters, setShowFilters] = useState(false);
  const hasActiveFilters =
    selectedShop !== 'all' || selectedCategory !== 'all' || selectedSize !== 'all' ||
    selectedCustomerType !== 'all' || dateFilter !== 'today' || reporterSearch.trim() !== '';


  // Table column filters (Excel-like)
  const [tableShopFilters, setTableShopFilters] = useState<string[]>([]);
  const [tableCategoryFilters, setTableCategoryFilters] = useState<string[]>([]);
  const [tableSizeFilters, setTableSizeFilters] = useState<string[]>([]);
  const [tableCustomerTypeFilters, setTableCustomerTypeFilters] = useState<string[]>([]);

  // Sorting state
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Bulk delete state (admin only)
  const [selectedEntries, setSelectedEntries] = useState<Set<string>>(new Set());
  const [isDeleting, setIsDeleting] = useState(false);

  // Re-fetch data when Manager's shop ID becomes available
  useEffect(() => {
    fetchData();
  }, [isManager, userShopId]);

  // Realtime synchronization: automatically updates when visits are logged/changed without page refresh
  useEffect(() => {
    const channelName = `rep_vis_${Math.random().toString(36).substring(2, 9)}`;
    let channel: any = null;
    try {
      channel = supabase
        .channel(channelName)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'goods_damaged_entries' }, () => {
          fetchData();
        })
        .subscribe();
    } catch {}

    const handleLocalEntryUpdate = () => {
      fetchData();
    };
    window.addEventListener('gd:entry_updated', handleLocalEntryUpdate);

    return () => {
      window.removeEventListener('gd:entry_updated', handleLocalEntryUpdate);
      if (channel) {
        try { supabase.removeChannel(channel); } catch {}
      }
    };
  }, [isManager, userShopId]);

  useEffect(() => {
    applyFilters();
  }, [entries, selectedShop, selectedCategory, selectedSize, selectedCustomerType, dateFilter, customDateFrom, customDateTo, reporterSearch]);

  const fetchData = async () => {
    try {
      setLoading(true);
      if (!navigator.onLine) {
        const restored = await hydrateFromCache();
        if (restored) return;
      }
      if (import.meta.env.DEV) console.log('Starting to fetch data...', { isManager, userShopId });

      // Fetch entries with images
      let query = supabase
        .from('goods_damaged_entries')
        .select('*')
        .order('created_at', { ascending: false });

      if (!isSuperAdmin && effectiveAdminId) {
        query = query.eq('admin_id', effectiveAdminId);
      }

      if (isManager && userShopId) {
        if (import.meta.env.DEV) console.log('Filtering by manager shop:', userShopId);
        query = query.eq('shop_id', userShopId);
      }

      const { data: entriesData, error: entriesError } = await query;

      if (entriesError) {
        if (import.meta.env.DEV) console.error('Error fetching entries:', entriesError);
        throw entriesError;
      }

      if (import.meta.env.DEV) console.log('Fetched entries:', entriesData);

      // Get entry IDs to filter images
      const entryIds = entriesData.map(e => e.id);

      // Fetch images only for the entries we have access to
      let imagesData: any[] = [];
      if (entryIds.length > 0) {
        const { data: imgData, error: imagesError } = await supabase
          .from('gd_entry_images')
          .select('*')
          .in('gd_entry_id', entryIds)
          .order('created_at', { ascending: true });

        if (imagesError) {
          if (import.meta.env.DEV) console.error('Error fetching images:', imagesError);
          // Don't throw - just log and continue with empty images
        } else {
          imagesData = imgData || [];
        }
      }

      if (import.meta.env.DEV) console.log('Fetched images for entries:', imagesData);

      // Shops table remains (branch RLS); everything else comes from custom fields
      let shopsQuery = supabase.from('shops').select('*').is('deleted_at', null).order('name');
      if (!isSuperAdmin && effectiveAdminId) {
        shopsQuery = shopsQuery.eq('admin_id', effectiveAdminId);
      }

      const [shopsRes, cvIndex] = await Promise.all([
        shopsQuery,
        fetchCustomValueIndex(entryIds, effectiveAdminId),
      ]);

      if (shopsRes.error) {
        if (import.meta.env.DEV) console.error('Error fetching shops:', shopsRes.error);
        throw shopsRes.error;
      }

      // Extra (non-standard) custom fields render as additional columns
      const extraFields: CustomFieldDef[] = cvIndex.visibleFields
        .filter(f => !f.is_standard)
        .map(f => ({ id: f.id, name: f.name, is_visible: f.is_visible, is_mandatory: f.is_mandatory, display_order: f.display_order, field_type: f.field_type }));

      const shopsList = shopsRes.data || [];
      const enrichedEntries = (entriesData || []).map(entry => {
        const shop = shopsList.find(s => s.id === entry.shop_id);
        const entryImages = imagesData.filter(img => img.gd_entry_id === entry.id);
        const customerTypeValue = stdValue(cvIndex, entry.id, 'customer_type');

        return {
          ...entry,
          shops: { name: stdValue(cvIndex, entry.id, 'shop') || shop?.name || 'Unknown Shop' },
          categories: { name: stdValue(cvIndex, entry.id, 'category') || 'Unknown Category' },
          sizes: { size: stdValue(cvIndex, entry.id, 'size') || 'Unknown Size' },
          customer_types: customerTypeValue ? { name: customerTypeValue } : undefined,
          gd_entry_images: entryImages,
          customFieldValues: cvIndex.valuesByEntry[entry.id] || {},
        };
      });

      const snapshot: ReportsSnapshot = {
        entries: enrichedEntries,
        shops: shopsList,
        categoryOptions: stdOptions(cvIndex, 'category'),
        sizeOptions: stdOptions(cvIndex, 'size'),
        customerTypeOptions: stdOptions(cvIndex, 'customer_type'),
        customFields: extraFields,
      };

      applySnapshot(snapshot);
      void cacheSet(reportsCacheKey, snapshot);

    } catch (error) {
      if (import.meta.env.DEV) console.error('Error fetching data:', error);
      const restored = await hydrateFromCache();
      if (!restored) toast.error('Failed to load reports data');
    } finally {
      setLoading(false);
    }
  };

  const applySnapshot = (snapshot: ReportsSnapshot) => {
    setEntries(snapshot.entries);
    setShops(snapshot.shops);
    setCategoryOptions(snapshot.categoryOptions);
    setSizeOptions(snapshot.sizeOptions);
    setCustomerTypeOptions(snapshot.customerTypeOptions);
    setCustomFields(snapshot.customFields);
  };

  /** Serve the last successful load when the network is unavailable. */
  const hydrateFromCache = async (): Promise<boolean> => {
    const cached = await cacheGet<ReportsSnapshot>(reportsCacheKey);
    if (!cached?.value?.entries) return false;
    applySnapshot(cached.value);
    toast.info(`Showing saved data from ${formatISTDateTime(cached.savedAt)}`);
    return true;
  };

  const applySavedFilters = (f: Record<string, any>) => {
    if (!f) return;
    setSelectedShop(f.selectedShop ?? 'all');
    setSelectedCategory(f.selectedCategory ?? 'all');
    setSelectedSize(f.selectedSize ?? 'all');
    setSelectedCustomerType(f.selectedCustomerType ?? 'all');
    setDateFilter(f.dateFilter ?? 'today');
    setReporterSearch(f.reporterSearch ?? '');
    setCustomDateFrom(f.customDateFrom ? new Date(f.customDateFrom) : undefined);
    setCustomDateTo(f.customDateTo ? new Date(f.customDateTo) : undefined);
  };

  const applyFilters = () => {
    let filtered = [...entries];

    // Shop filter
    if (selectedShop !== 'all') {
      filtered = filtered.filter(entry => entry.shop_id === selectedShop);
    }

    // Category filter (custom field value)
    if (selectedCategory !== 'all') {
      filtered = filtered.filter(entry => entry.categories?.name === selectedCategory);
    }

    // Size filter (custom field value)
    if (selectedSize !== 'all') {
      filtered = filtered.filter(entry => entry.sizes?.size === selectedSize);
    }

    // Customer type filter (custom field value)
    if (selectedCustomerType !== 'all') {
      filtered = filtered.filter(entry => entry.customer_types?.name === selectedCustomerType);
    }


    // Date filter
    if (dateFilter !== 'all') {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

      switch (dateFilter) {
        case 'today':
          filtered = filtered.filter(entry => {
            const entryDate = new Date(entry.created_at);
            return entryDate >= today;
          });
          break;
        case 'yesterday':
          const yesterday = new Date(today);
          yesterday.setDate(yesterday.getDate() - 1);
          filtered = filtered.filter(entry => {
            const entryDate = new Date(entry.created_at);
            return entryDate >= yesterday && entryDate < today;
          });
          break;
        case 'week':
          const weekAgo = new Date(today);
          weekAgo.setDate(weekAgo.getDate() - 7);
          filtered = filtered.filter(entry => {
            const entryDate = new Date(entry.created_at);
            return entryDate >= weekAgo;
          });
          break;
        case 'month':
          const monthAgo = new Date(today);
          monthAgo.setMonth(monthAgo.getMonth() - 1);
          filtered = filtered.filter(entry => {
            const entryDate = new Date(entry.created_at);
            return entryDate >= monthAgo;
          });
          break;
        case 'year':
          const yearAgo = new Date(today);
          yearAgo.setFullYear(yearAgo.getFullYear() - 1);
          filtered = filtered.filter(entry => {
            const entryDate = new Date(entry.created_at);
            return entryDate >= yearAgo;
          });
          break;
        case 'custom':
          if (customDateFrom && customDateTo) {
            filtered = filtered.filter(entry => {
              const entryDate = new Date(entry.created_at);
              return entryDate >= customDateFrom && entryDate <= customDateTo;
            });
          }
          break;
      }
    }

    // Global search across all visible columns
    if (reporterSearch.trim()) {
      const q = reporterSearch.trim().toLowerCase();
      filtered = filtered.filter(entry => {
        const hay = [
          entry.employee_name,
          entry.notes,
          entry.shops?.name,
          entry.categories?.name,
          entry.sizes?.size,
          entry.customer_types?.name,
          formatISTDateTime(entry.created_at),
        ].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(q);
      });
    }

    setFilteredEntries(filtered);
  };

  // Compute summary statistics
  const summary = useMemo(() => {
    if (!filteredEntries || filteredEntries.length === 0) {
      return null;
    }

    const byShop: Record<string, number> = {};
    const byCategory: Record<string, number> = {};
    const bySize: Record<string, number> = {};
    const byCustomerType: Record<string, number> = {};
    const byNotes: Record<string, number> = {};
    let firstDate = filteredEntries[0].created_at;
    let lastDate = filteredEntries[0].created_at;

    filteredEntries.forEach((report) => {
      // Count by shop
      const shopName = report.shops?.name || 'Unknown';
      byShop[shopName] = (byShop[shopName] || 0) + 1;

      // Count by category
      const categoryName = report.categories?.name || 'Unknown';
      byCategory[categoryName] = (byCategory[categoryName] || 0) + 1;

      // Count by size
      const sizeName = report.sizes?.size || 'Unknown';
      bySize[sizeName] = (bySize[sizeName] || 0) + 1;

      // Count by customer type
      const customerType = report.customer_types?.name || 'Unknown';
      byCustomerType[customerType] = (byCustomerType[customerType] || 0) + 1;

      // Count by notes (first 50 characters as grouping key)
      const noteKey = report.notes ? report.notes.substring(0, 50).trim() : 'No notes';
      byNotes[noteKey] = (byNotes[noteKey] || 0) + 1;

      // Track date range
      if (report.created_at < firstDate) firstDate = report.created_at;
      if (report.created_at > lastDate) lastDate = report.created_at;
    });

    return {
      totalEntries: filteredEntries.length,
      byShop,
      byCategory,
      bySize,
      byCustomerType,
      byNotes,
      firstDate: formatISTDate(firstDate),
      lastDate: formatISTDate(lastDate),
    };
  }, [filteredEntries]);

  // Apply table column filters and sorting for table view
  const tableFilteredEntries = useMemo(() => {
    let result = filteredEntries;

    if (tableShopFilters.length > 0) {
      result = result.filter(e => tableShopFilters.includes(e.shops.name));
    }
    if (tableCategoryFilters.length > 0) {
      result = result.filter(e => tableCategoryFilters.includes(e.categories.name));
    }
    if (tableSizeFilters.length > 0) {
      result = result.filter(e => tableSizeFilters.includes(e.sizes.size));
    }
    if (tableCustomerTypeFilters.length > 0) {
      result = result.filter(e => tableCustomerTypeFilters.includes(e.customer_types?.name || 'N/A'));
    }

    // Apply sorting
    if (sortColumn) {
      result = [...result].sort((a, b) => {
        let aVal: string = '';
        let bVal: string = '';

        switch (sortColumn) {
          case 'shop':
            aVal = a.shops.name;
            bVal = b.shops.name;
            break;
          case 'category':
            aVal = a.categories.name;
            bVal = b.categories.name;
            break;
          case 'size':
            aVal = a.sizes.size;
            bVal = b.sizes.size;
            break;
          case 'customerType':
            aVal = a.customer_types?.name || 'N/A';
            bVal = b.customer_types?.name || 'N/A';
            break;
          case 'notes':
            aVal = a.notes || '';
            bVal = b.notes || '';
            break;
          case 'date':
            aVal = a.created_at || '';
            bVal = b.created_at || '';
            break;
        }

        const comparison = aVal.localeCompare(bVal);
        return sortDirection === 'asc' ? comparison : -comparison;
      });
    }

    return result;
  }, [filteredEntries, tableShopFilters, tableCategoryFilters, tableSizeFilters, tableCustomerTypeFilters, sortColumn, sortDirection]);

  // Paginated entries
  const paginatedEntries = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return tableFilteredEntries.slice(startIndex, startIndex + pageSize);
  }, [tableFilteredEntries, currentPage, pageSize]);

  const totalPages = useMemo(() => Math.ceil(tableFilteredEntries.length / pageSize), [tableFilteredEntries.length, pageSize]);

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [tableShopFilters, tableCategoryFilters, tableSizeFilters, tableCustomerTypeFilters, filteredEntries]);

  // Handle sort
  const handleSort = (column: string) => {
    if (sortColumn === column) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(column);
      setSortDirection('asc');
    }
  };

  // Get sort icon
  const getSortIcon = (column: string) => {
    if (sortColumn !== column) {
      return <ArrowUpDown className="h-3 w-3 ml-1 text-muted-foreground" />;
    }
    return sortDirection === 'asc'
      ? <ArrowUp className="h-3 w-3 ml-1 text-primary" />
      : <ArrowDown className="h-3 w-3 ml-1 text-primary" />;
  };

  // Get unique values for column filters
  const uniqueShopNames = useMemo(() => [...new Set(filteredEntries.map(e => e.shops.name))].sort(), [filteredEntries]);
  const uniqueCategoryNames = useMemo(() => [...new Set(filteredEntries.map(e => e.categories.name))].sort(), [filteredEntries]);
  const uniqueSizeNames = useMemo(() => [...new Set(filteredEntries.map(e => e.sizes.size))].sort(), [filteredEntries]);
  const uniqueCustomerTypeNames = useMemo(() => [...new Set(filteredEntries.map(e => e.customer_types?.name || 'N/A'))].sort(), [filteredEntries]);

  // Toggle filter value
  const toggleFilter = (value: string, filters: string[], setFilters: React.Dispatch<React.SetStateAction<string[]>>) => {
    if (filters.includes(value)) {
      setFilters(filters.filter(f => f !== value));
    } else {
      setFilters([...filters, value]);
    }
  };

  // Select all / Clear all for a filter
  const selectAllFilter = (values: string[], setFilters: React.Dispatch<React.SetStateAction<string[]>>) => {
    setFilters([...values]);
  };

  const clearFilter = (setFilters: React.Dispatch<React.SetStateAction<string[]>>) => {
    setFilters([]);
  };

  // Column filter dropdown component - entire header clickable
  const ColumnFilterDropdown = ({
    title,
    values,
    selectedFilters,
    setFilters,
    sortKey,
    showSort = true
  }: {
    title: string;
    values: string[];
    selectedFilters: string[];
    setFilters: React.Dispatch<React.SetStateAction<string[]>>;
    sortKey?: string;
    showSort?: boolean;
  }) => (
    <Popover>
      <PopoverTrigger asChild>
        <div className="flex items-center cursor-pointer hover:text-primary/80 transition-colors select-none">
          <span>{title}</span>
          <ChevronDown className={`h-3 w-3 ml-1 ${selectedFilters.length > 0 ? 'text-primary' : 'text-muted-foreground'}`} />
          {showSort && sortKey && (
            <span onClick={(e) => { e.stopPropagation(); handleSort(sortKey); }}>
              {getSortIcon(sortKey)}
            </span>
          )}
        </div>
      </PopoverTrigger>
      <PopoverContent className="w-48 p-2" align="start">
        <div className="space-y-2">
          <div className="flex gap-1 border-b pb-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-6 text-xs flex-1"
              onClick={() => selectAllFilter(values, setFilters)}
            >
              Select All
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 text-xs flex-1"
              onClick={() => clearFilter(setFilters)}
            >
              Clear
            </Button>
          </div>
          <ScrollArea className="h-40">
            <div className="space-y-1">
              {values.map((value) => (
                <div
                  key={value}
                  className="flex items-center gap-2 px-1 py-1 hover:bg-muted rounded cursor-pointer"
                  onClick={() => toggleFilter(value, selectedFilters, setFilters)}
                >
                  <Checkbox
                    checked={selectedFilters.includes(value)}
                    className="h-3.5 w-3.5"
                  />
                  <span className="text-xs truncate">{value}</span>
                </div>
              ))}
            </div>
          </ScrollArea>
        </div>
      </PopoverContent>
    </Popover>
  );

  // Bulk delete functions (admin only)
  const toggleSelectEntry = (entryId: string) => {
    setSelectedEntries(prev => {
      const newSet = new Set(prev);
      if (newSet.has(entryId)) {
        newSet.delete(entryId);
      } else {
        newSet.add(entryId);
      }
      return newSet;
    });
  };

  const toggleSelectAll = () => {
    if (selectedEntries.size === paginatedEntries.length) {
      setSelectedEntries(new Set());
    } else {
      setSelectedEntries(new Set(paginatedEntries.map(e => e.id)));
    }
  };

  const handleBulkDelete = async () => {
    if (selectedEntries.size === 0) return;
    
    setIsDeleting(true);
    try {
      const idsToDelete = Array.from(selectedEntries);
      
      // Delete associated images from storage first
      for (const id of idsToDelete) {
        const entry = entries.find(e => e.id === id);
        if (entry?.gd_entry_images?.length) {
          for (const img of entry.gd_entry_images) {
            const path = storedFilePath(img.image_url, 'gd-entry-images');
            if (path) {
              await supabase.storage.from('gd-entry-images').remove([path]);
            }
          }
        }
        if (entry?.voice_note_url) {
          const voicePath = storedFilePath(entry.voice_note_url, 'gd-voice-notes');
          if (voicePath) {
            await supabase.storage.from('gd-voice-notes').remove([voicePath]);
          }
        }
      }

      // Delete image records
      await supabase.from('gd_entry_images').delete().in('gd_entry_id', idsToDelete);

      // Delete entries
      const { error } = await supabase.from('goods_damaged_entries').delete().in('id', idsToDelete);
      
      if (error) throw error;

      toast.success(`Deleted ${idsToDelete.length} entries`);
      setSelectedEntries(new Set());
      fetchData();
    } catch (error: any) {
      if (import.meta.env.DEV) console.error('Bulk delete error:', error);
      toast.error(error.message || 'Failed to delete entries');
    } finally {
      setIsDeleting(false);
    }
  };

  // Export table data to Excel — runs as a background job with progress
  const exportTableExcel = () => {
    if (tableFilteredEntries.length === 0) {
      toast.error('No data to export');
      return;
    }

    const entries = [...tableFilteredEntries];
    const fields = [...customFields];

    startJob(`Excel export · ${entries.length} rows`, 'excel', async ({ setProgress, tick }) => {
      const exportData: Record<string, any>[] = [];
      for (let index = 0; index < entries.length; index++) {
        const entry = entries[index];
        const base: Record<string, any> = {
          'S.NO': index + 1,
          'SHOP': entry.shops.name,
          'CATEGORY': entry.categories.name,
          'SIZE': entry.sizes.size,
          'CUSTOMER TYPE': entry.customer_types?.name || 'N/A',
        };
        fields.forEach(cf => {
          base[cf.name.toUpperCase()] = entry.customFieldValues?.[cf.id] || 'N/A';
        });
        base['NOTES'] = entry.notes || '';
        base['DATE AND TIME'] = formatDateTime(entry.created_at!);
        exportData.push(base);

        if (index % 250 === 0) {
          setProgress((index / entries.length) * 80, `Processing ${index + 1} of ${entries.length}…`);
          await tick();
        }
      }

      setProgress(85, 'Building workbook…');
      await tick();

      const ws = XLSX.utils.json_to_sheet(exportData);
      const headerCount = 5 + fields.length + 2;
      ws['!cols'] = [
        { wch: 5 }, { wch: 12 }, { wch: 12 }, { wch: 8 }, { wch: 14 },
        ...fields.map(() => ({ wch: 12 })),
        { wch: 30 }, { wch: 16 },
      ];
      ws['!freeze'] = { xSplit: 0, ySplit: 1 } as any;
      ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: exportData.length, c: headerCount - 1 } }) };
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Lost Sale Reports');


      setProgress(95, 'Packaging file…');
      await tick();

      const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([out], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });

      return {
        blob,
        fileName: `gd-reports-table-${formatISTFileName(new Date())}.xlsx`,
        message: `${entries.length} rows ready to download`,
      };
    });

    toast.success('Excel export started — track progress in the corner');
  };

  // Export table data to PDF (HTML print method, supports Tamil + images) as a background job
  const exportTablePDF = () => {
    if (tableFilteredEntries.length === 0) {
      toast.error('No data to export');
      return;
    }

    const entries = [...tableFilteredEntries];
    const fields = [...customFields];

    startJob(`PDF export · ${entries.length} rows`, 'pdf', async ({ setProgress, tick }) => {
      const rows: CellContent[][] = [];
      for (let index = 0; index < entries.length; index++) {
        const entry = entries[index];
        rows.push([
          String(index + 1),
          entry.shops.name,
          entry.categories.name,
          entry.sizes.size,
          entry.customer_types?.name || 'N/A',
          ...fields.map(cf => entry.customFieldValues?.[cf.id] || 'N/A'),
          entry.notes || '',
          makeImageCell((entry.gd_entry_images || []).map(img => img.image_url)),
          formatDateTime(entry.created_at!),
        ]);
        if (index % 200 === 0) {
          setProgress((index / entries.length) * 90, `Rendering ${index + 1} of ${entries.length}…`);
          await tick();
        }
      }

      setProgress(95, 'Preparing document…');
      await tick();

      const openPdf = () => exportToPDFViaHTML({
        title: 'Lost Sale Reports',
        subtitle: `Generated: ${formatISTDateTime(new Date())} (IST)`,
        columns: [
          { header: 'S.NO', width: '40px', align: 'center' },
          { header: 'SHOP', width: '10%' },
          { header: 'CATEGORY', width: '10%' },
          { header: 'SIZE', width: '6%', align: 'center' },
          { header: 'CUSTOMER TYPE', width: '10%' },
          ...fields.map(cf => ({ header: cf.name.toUpperCase(), width: '8%' })),
          { header: 'NOTES' },
          { header: 'IMAGE', width: '12%', align: 'center' as const },
          { header: 'DATE AND TIME (IST)', width: '13%' },
        ],
        rows,
        orientation: 'landscape',
      });

      openPdf();

      return { openAction: openPdf, message: 'PDF ready — reopen anytime' };
    });

    toast.success('PDF export started — track progress in the corner');
  };

  const formatTime12Hour = (date: Date | string) => {
    return formatISTDateTime(date);
  };

  const formatDateTime = (dateString: string) => {
    return formatISTDateTime(dateString);
  };

  // --- WhatsApp follow-up (uses only this tenant's own entry values) ---
  const phoneFields = useMemo(
    () => customFields.filter(f => (f.field_type || '') === 'phone'),
    [customFields],
  );

  const buildFollowUpContext = useCallback((entry: any): FollowUpContext | null => {
    const rawPhone = phoneFields
      .map(f => entry.customFieldValues?.[f.id])
      .find(v => isValidPhone(v));
    if (!rawPhone) return null;

    const extras: Record<string, string> = {};
    customFields.forEach(f => {
      if ((f.field_type || '') === 'phone') return;
      const val = entry.customFieldValues?.[f.id];
      if (val) extras[f.name] = val;
    });

    const reasonField = customFields.find(f => /reason/i.test(f.name));
    const reason = (reasonField && entry.customFieldValues?.[reasonField.id])
      || entry.customer_types?.name
      || entry.categories?.name;
    if (reasonField) delete extras[reasonField.name];

    return {
      phone: rawPhone,
      shopName: entry.shops?.name,
      reason,
      category: entry.categories?.name,
      size: entry.sizes?.size,
      customerType: entry.customer_types?.name,
      notes: entry.notes,
      visitedAt: entry.created_at,
      extras,
      reporterName: entry.employee_name || undefined,
    };
  }, [customFields, phoneFields]);



  // Helper function to fetch image as base64
  const fetchImageAsBase64 = async (imageUrl: string): Promise<string | null> => {
    try {
      const response = await fetch(imageUrl);
      const blob = await response.blob();
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch (error) {
      if (import.meta.env.DEV) console.error('Error fetching image:', error);
      return null;
    }
  };

  // Enhanced Excel export with image thumbnails embedded
  const exportExcelMulti = async () => {
    if (filteredEntries.length === 0) {
      toast.error('No data to export');
      return;
    }

    try {
      toast.info('Preparing Excel export with embedded image thumbnails...');

      const wb = XLSX.utils.book_new();

      // Prepare data for export with embedded images
      const exportData = await Promise.all(
        filteredEntries.map(async (entry) => {
          const baseData: Record<string, any> = {
            Date: formatTime12Hour(new Date(entry.created_at)),
            Shop: entry.shops.name,
            Category: entry.categories.name,
            Size: entry.sizes.size,
            'Customer Type': entry.customer_types?.name || 'Not specified',
          };
          customFields.forEach(cf => {
            baseData[cf.name] = entry.customFieldValues?.[cf.id] || 'N/A';
          });
          baseData['Reporter'] = entry.employee_name || 'Unknown';
          baseData['Notes'] = entry.notes || '';

          // Process up to 3 images for this entry
          if (entry.gd_entry_images.length > 0) {
            try {
              const imagePromises = entry.gd_entry_images.slice(0, 3).map(async (img, index) => {
                const base64 = await fetchImageAsBase64(img.image_url);
                if (base64) {
                  // Create a small thumbnail representation for Excel
                  return {
                    name: img.image_name || `Image ${index + 1}`,
                    data: base64,
                    url: img.image_url
                  };
                }
                return null;
              });

              const imageData = await Promise.all(imagePromises);
              const validImages = imageData.filter(img => img !== null);

              if (validImages.length > 0) {
                // Create a cell with image thumbnails data
                const imageInfo = validImages.map(img => `📸 ${img?.name || 'Image'}`).join(' | ');
                return {
                  ...baseData,
                  Images: `${validImages.length} embedded: ${imageInfo}`,
                  ImageThumbnails: validImages // Store for potential embedding
                };
              }
            } catch (error) {
              if (import.meta.env.DEV) console.error('Error processing images for entry:', entry.id, error);
            }
          }

          return {
            ...baseData,
            Images: 'No images',
            ImageThumbnails: []
          };
        })
      );

      // Create enhanced workbook with image data
      const createWorksheetWithImageThumbnails = (name: string, data: any[]) => {
        // Clean data for export (remove thumbnail data from sheet)
        const cleanData = data.map(({ ImageThumbnails, ...rest }) => rest);
        const ws = XLSX.utils.json_to_sheet(cleanData, { skipHeader: false });

        // Enhanced styling for image cells
        const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
        for (let R = range.s.r + 1; R <= range.e.r; ++R) {
          const imageCell = ws[XLSX.utils.encode_cell({ r: R, c: 6 })]; // Images column (now at index 6)
          if (imageCell && imageCell.v && imageCell.v.includes('embedded')) {
            imageCell.s = {
              fill: { fgColor: { rgb: "E3F2FD" } },
              font: { sz: 10, color: { rgb: "1976D2" } },
              alignment: { wrapText: true, vertical: "center" }
            };
          }
        }

        // Auto-width and formatting
        const colWidths = [
          { wch: 18 }, // Date
          { wch: 15 }, // Shop
          { wch: 15 }, // Category
          { wch: 10 }, // Size
          { wch: 15 }, // Customer Type
          ...customFields.map(() => ({ wch: 15 })),
          { wch: 15 }, // Reporter
          { wch: 30 }, // Notes
          { wch: 40 }, // Images (wider for thumbnail info)
        ];
        ws['!cols'] = colWidths;

        // Set row heights for better display
        ws['!rows'] = [{ hpx: 25 }, ...data.map(() => ({ hpx: 45 }))];
        ws['!freeze'] = { xSplit: 0, ySplit: 1, topLeftCell: 'A2', activePane: 'bottomLeft', state: 'frozen' };

        return ws;
      };

      // Create sheets with enhanced image data
      const overallWs = createWorksheetWithImageThumbnails('Overall Report', exportData);
      XLSX.utils.book_append_sheet(wb, overallWs, 'Overall Report');

      // Shop-wise sheets
      const uniqueShops = [...new Set((exportData as any[]).map((d: any) => d.Shop).filter(Boolean))].sort();
      for (const shop of uniqueShops) {
        const shopData = (exportData as any[]).filter((d: any) => d.Shop === shop);
        const sheetName = `Shop - ${shop}`.slice(0, 31);
        const ws = createWorksheetWithImageThumbnails(sheetName, shopData);
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
      }

      // Category-wise sheets
      const uniqueCategories = [...new Set((exportData as any[]).map((d: any) => d.Category).filter(Boolean))].sort();
      for (const category of uniqueCategories) {
        const categoryData = (exportData as any[]).filter((d: any) => d.Category === category);
        const sheetName = `Category - ${category}`.slice(0, 31);
        const ws = createWorksheetWithImageThumbnails(sheetName, categoryData);
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
      }

      const fileName = `${formatISTFileName(new Date(), 'gd_report_with_images')}.xlsx`;
      XLSX.writeFile(wb, fileName, { compression: true });

      logAudit({
        action: 'data_export',
        targetType: 'lost_sale_reports',
        details: { format: 'excel', count: filteredEntries.length, mode: 'multi_sheet' },
      });

      toast.success(`Excel report exported with embedded image thumbnails! ${filteredEntries.length} entries across multiple sheets`);
    } catch (error) {
      if (import.meta.env.DEV) console.error('Error exporting Excel:', error);
      toast.error('Failed to export Excel. Please try again.');
    }
  };

  const [isExportingWithImages, setIsExportingWithImages] = useState(false);

  const exportExcelAdvanced = async () => {
    if (filteredEntries.length === 0) {
      toast.error('No data to export');
      return;
    }

    try {
      setIsExportingWithImages(true);
      toast.info('Generating Excel with embedded images... This may take a moment.');

      const { data, error } = await supabase.functions.invoke('export-excel-with-images', {
        body: {
          entries: filteredEntries.map(entry => ({
            ...entry,
            gd_entry_images: entry.gd_entry_images.slice(0, 3)
          }))
        }
      });

      if (error) throw error;

      // Handle the Excel blob response
      let blob: Blob;
      if (data instanceof Blob) {
        blob = data;
      } else if (data instanceof ArrayBuffer) {
        blob = new Blob([data], { 
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' 
        });
      } else {
        // If it's a string or other format, try to convert
        blob = new Blob([data], { 
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' 
        });
      }

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${formatISTFileName(new Date(), 'gd_report_with_images')}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      logAudit({
        action: 'data_export',
        targetType: 'lost_sale_reports',
        details: { format: 'excel', count: filteredEntries.length, mode: 'embedded_images' },
      });

      toast.success(`Excel exported with ${filteredEntries.length} entries and embedded images!`);
    } catch (error) {
      if (import.meta.env.DEV) console.error('Error with advanced export:', error);
      toast.error('Failed to export with images. Using fallback method...');
      exportExcelMulti();
    } finally {
      setIsExportingWithImages(false);
    }
  };

  // Send GD alert manually
  const sendGDAlert = async () => {
    try {
      toast.info('Checking thresholds and sending alerts...');
      
      const { data, error } = await supabase.functions.invoke('send-gd-alert', {
        body: {
          checkPeriod: 'daily',
          threshold: 5
        }
      });

      if (error) throw error;

      if (data.alertShops?.length > 0) {
        toast.success(`Alert sent for ${data.alertShops.length} shop(s) exceeding threshold`);
      } else {
        toast.info('No shops exceeded the threshold. No alerts sent.');
      }
    } catch (error: any) {
      if (import.meta.env.DEV) console.error('Error sending alert:', error);
      toast.error(error.message || 'Failed to send alert');
    }
  };

  const exportReportPDF = async () => {
    if (filteredEntries.length === 0) {
      toast.error('No data to export');
      return;
    }

    try {
      // Prepare data with image cells
      const exportData = filteredEntries.map(entry => {
        const base: Record<string, any> = {
          Date: formatTime12Hour(new Date(entry.created_at)),
          Shop: entry.shops.name,
          Category: entry.categories.name,
          Size: entry.sizes.size,
          'Customer Type': entry.customer_types?.name || 'Not specified',
        };
        customFields.forEach(cf => {
          base[cf.name] = entry.customFieldValues?.[cf.id] || 'N/A';
        });
        base['Reporter'] = entry.employee_name || 'Unknown';
        base['Notes'] = entry.notes || '';
        base['Images'] = makeImageCell((entry.gd_entry_images || []).map(img => img.image_url));
        return base;
      });

      const columns = [
        { header: 'DATE', width: '11%' },
        { header: 'SHOP', width: '9%' },
        { header: 'CATEGORY', width: '9%' },
        { header: 'SIZE', width: '6%', align: 'center' as const },
        { header: 'CUSTOMER TYPE', width: '9%' },
        ...customFields.map(cf => ({ header: cf.name.toUpperCase(), width: '7%' })),
        { header: 'REPORTER', width: '9%' },
        { header: 'NOTES' },
        { header: 'IMAGE', width: '12%', align: 'center' as const }
      ];

      const toRow = (d: Record<string, any>): CellContent[] => [
        d.Date, d.Shop, d.Category, d.Size, d['Customer Type'],
        ...customFields.map(cf => d[cf.name] || 'N/A'),
        d.Reporter, d.Notes, d.Images
      ];

      // Build sections: Overall + Shop-wise + Category-wise
      type Section = { title: string; rows: CellContent[][] };
      const sections: Section[] = [];

      // Overall
      sections.push({
        title: 'Overall Report',
        rows: exportData.map((d) => toRow(d))
      });

      // Shop-wise
      const uniqueShops = [...new Set(exportData.map(d => d.Shop))].sort();
      for (const shop of uniqueShops) {
        const shopData = exportData.filter(d => d.Shop === shop);
        sections.push({
          title: `Shop - ${shop}`,
          rows: shopData.map((d) => toRow(d))
        });
      }

      // Category-wise
      const uniqueCategories = [...new Set(exportData.map(d => d.Category))].sort();
      for (const category of uniqueCategories) {
        const catData = exportData.filter(d => d.Category === category);
        sections.push({
          title: `Category - ${category}`,
          rows: catData.map((d) => toRow(d))
        });
      }

      // Use multi-section HTML PDF export
      exportMultiSectionPDFViaHTML({
        title: 'Lost Sale Multi-Sheet Report',
        subtitle: `Generated: ${formatISTDateTime(new Date())} | Total: ${filteredEntries.length} entries`,
        columns,
        sections,
        orientation: 'landscape',
      });

      logAudit({
        action: 'data_export',
        targetType: 'lost_sale_reports',
        details: { format: 'pdf', count: filteredEntries.length, sectionsCount: sections.length },
      });

      toast.success(`PDF report opened! ${filteredEntries.length} entries across ${sections.length} sections`);
    } catch (error) {
      if (import.meta.env.DEV) console.error('Error exporting multi-sheet PDF:', error);
      toast.error('Failed to export PDF. Please try again.');
    }
  };

  const clearFilters = () => {
    setSelectedShop('all');
    setSelectedCategory('all');
    setSelectedSize('all');
    setSelectedCustomerType('all');
    setDateFilter('today');
    setCustomDateFrom(undefined);
    setCustomDateTo(undefined);
  };

  if (loading) {
    return <div className="flex justify-center items-center h-64">Loading reports...</div>;
  }

  return (
    <div className="space-y-6 w-full min-w-0">
      <Tabs defaultValue={initialTab} className="w-full space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b">
          <TabsList className="flex overflow-x-auto w-full sm:w-auto p-1.5 bg-muted/60 border rounded-xl gap-1.5 h-auto">
            <TabsTrigger
              value="visits"
              className="group flex-1 min-h-11 flex items-center justify-center gap-2 py-2 px-2.5 sm:px-3 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 rounded-lg transition-all data-[state=active]:bg-gradient-to-r data-[state=active]:from-indigo-600 data-[state=active]:to-blue-600 data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:shadow-indigo-500/20 data-[state=inactive]:text-muted-foreground data-[state=inactive]:hover:text-foreground data-[state=inactive]:hover:bg-background/50"
            >
              <FileText className="h-4 w-4 text-indigo-500 group-data-[state=active]:text-white transition-colors shrink-0" />
              <span className="font-semibold hidden sm:inline whitespace-nowrap">Lost Visit Reports</span>
              <span className="font-semibold sm:hidden whitespace-nowrap">Lost Visits</span>
            </TabsTrigger>
            <TabsTrigger
              value="requirements"
              className="group flex-1 min-h-11 flex items-center justify-center gap-2 py-2 px-2.5 sm:px-3 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 rounded-lg transition-all data-[state=active]:bg-gradient-to-r data-[state=active]:from-emerald-600 data-[state=active]:to-teal-600 data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:shadow-emerald-500/20 data-[state=inactive]:text-muted-foreground data-[state=inactive]:hover:text-foreground data-[state=inactive]:hover:bg-background/50"
            >
              <ClipboardList className="h-4 w-4 text-emerald-500 group-data-[state=active]:text-white transition-colors shrink-0" />
              <span className="font-semibold hidden sm:inline whitespace-nowrap">Requirements Report</span>
              <span className="font-semibold sm:hidden whitespace-nowrap">Requirements</span>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="requirements" className="space-y-4">
          <RequirementsReport rows={stockReqs} />
        </TabsContent>

        <TabsContent value="visits" className="space-y-4">
          {summary && <AIInsightsPanel context="reports" data={summary} />}
          <Card className="w-full">
        <CardHeader className="rounded-t-2xl border-b bg-gradient-to-r from-background to-muted/20 py-3 px-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <CardTitle className="text-base sm:text-lg font-bold tracking-tight flex items-center gap-2">
                Lost Sale Reports
                {!isOnline && (
                  <span className="text-[10px] font-normal text-orange-500 bg-orange-50 px-1.5 py-0.5 rounded-full border border-orange-100">
                    Offline
                  </span>
                )}
                {pendingCount > 0 && (
                  <span className="text-[10px] font-normal text-blue-500 bg-blue-50 px-1.5 py-0.5 rounded-full border border-blue-100">
                    {pendingCount} pending
                  </span>
                )}
              </CardTitle>
              <CardDescription className="text-xs">
                {entries.length} entries
              </CardDescription>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant={hasActiveFilters ? 'default' : 'outline'}
                size="sm"
                onClick={() => setShowFilters(v => !v)}
                className="h-8 gap-1.5 text-xs"
              >
                <Filter className="h-3.5 w-3.5" />
                Filters
                {hasActiveFilters && (
                  <span className="ml-0.5 rounded-full bg-background/80 text-foreground w-4 h-4 flex items-center justify-center text-[10px] font-bold">!</span>
                )}
              </Button>
            </div>
          </div>

        </CardHeader>
        {showFilters && (
        <CardContent className="space-y-4 pt-4">
          <SavedViewsBar
            page="reports"
            getFilters={() => ({
              selectedShop,
              selectedCategory,
              selectedSize,
              selectedCustomerType,
              dateFilter,
              reporterSearch,
              customDateFrom: customDateFrom ? customDateFrom.toISOString() : null,
              customDateTo: customDateTo ? customDateTo.toISOString() : null,
            })}
            onApply={applySavedFilters}
            onDefaultLoaded={applySavedFilters}
          />
          {/* Global search across all columns */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">Search</Label>
            <Input
              type="text"
              placeholder="Search across reporter, shop, category, size, customer type, notes, date..."
              value={reporterSearch}
              onChange={(e) => setReporterSearch(e.target.value)}
              className="w-full"
            />
          </div>

          {/* Mobile-friendly grid layout */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">

            <div className="space-y-2 min-w-0">
              <Label className="text-sm font-medium">Date Range</Label>
              <Select value={dateFilter} onValueChange={setDateFilter}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Time</SelectItem>
                  <SelectItem value="today">Today</SelectItem>
                  <SelectItem value="yesterday">Yesterday</SelectItem>
                  <SelectItem value="week">This Week</SelectItem>
                  <SelectItem value="month">This Month</SelectItem>
                  <SelectItem value="year">This Year</SelectItem>
                  <SelectItem value="custom">Custom Range</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2 min-w-0">
              <Label className="text-sm font-medium">{labels.shops}</Label>
              <Select value={selectedShop} onValueChange={setSelectedShop}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All {labels.shops}s</SelectItem>
                  {shops.map(shop => (
                    <SelectItem key={shop.id} value={shop.id}>
                      {shop.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2 min-w-0">
              <Label className="text-sm font-medium">{labels.category}</Label>
              <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All {labels.category}</SelectItem>
                  {categoryOptions.map(name => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2 min-w-0">
              <Label className="text-sm font-medium">{labels.size}</Label>
              <Select value={selectedSize} onValueChange={setSelectedSize}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All {labels.size}</SelectItem>
                  {sizeOptions.map(name => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2 min-w-0">
              <Label className="text-sm font-medium">{labels.customer_type}</Label>
              <Select value={selectedCustomerType} onValueChange={setSelectedCustomerType}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All {labels.customer_type}</SelectItem>
                  {customerTypeOptions.map(name => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}

                </SelectContent>
              </Select>
            </div>

          </div>



          {dateFilter === 'custom' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div className="space-y-2 min-w-0">
                <Label className="text-sm font-medium">From Date</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="w-full justify-start text-left">
                      <CalendarIcon className="mr-2 h-4 w-4 flex-shrink-0" />
                      <span className="truncate">
                        {customDateFrom ? formatISTDate(customDateFrom) : 'Pick a date'}
                      </span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0">
                    <Calendar
                      mode="single"
                      selected={customDateFrom}
                      onSelect={setCustomDateFrom}
                      disabled={(date) => date > new Date()}
                      initialFocus
                      className="pointer-events-auto"
                    />
                  </PopoverContent>
                </Popover>
              </div>
              <div className="space-y-2 min-w-0">
                <Label className="text-sm font-medium">To Date</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="w-full justify-start text-left">
                      <CalendarIcon className="mr-2 h-4 w-4 flex-shrink-0" />
                      <span className="truncate">
                        {customDateTo ? formatISTDate(customDateTo) : 'Pick a date'}
                      </span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0">
                    <Calendar
                      mode="single"
                      selected={customDateTo}
                      onSelect={setCustomDateTo}
                      disabled={(date) => {
                        const today = new Date();
                        today.setHours(23, 59, 59, 999);
                        if (date > today) return true;
                        if (customDateFrom) {
                          return date < customDateFrom;
                        }
                        return false;
                      }}
                      initialFocus
                      className="pointer-events-auto"
                    />
                  </PopoverContent>
                </Popover>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2 sm:gap-3">
            <Button onClick={clearFilters} variant="outline" className="w-full sm:w-auto">
              Clear Filters
            </Button>
          </div>
        </CardContent>
        )}

      </Card>

      <Card className="w-full">
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <CardTitle className="text-lg sm:text-xl">Lost Sale Reports</CardTitle>
              <CardDescription className="text-sm">
                Showing {viewMode === 'table' ? tableFilteredEntries.length : filteredEntries.length} of {entries.length} entries
                {viewMode === 'table' && (tableShopFilters.length > 0 || tableCategoryFilters.length > 0 || tableSizeFilters.length > 0 || tableCustomerTypeFilters.length > 0) && (
                  <span className="text-primary ml-1">(column filters active)</span>
                )}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* Bulk Delete Button - Admin only */}
              {isAdmin && selectedEntries.size > 0 && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive" size="sm" className="gap-1" disabled={isDeleting}>
                      <Trash2 className="h-4 w-4" />
                      Delete ({selectedEntries.size})
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle className="flex items-center gap-2">
                        <AlertTriangle className="h-5 w-5 text-destructive" />
                        Delete {selectedEntries.size} Entries?
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        This will permanently delete the selected entries along with their images and voice notes. This action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={handleBulkDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                        {isDeleting ? 'Deleting...' : 'Delete'}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
              {/* Table Export Buttons - only show in table view */}
              {viewMode === 'table' && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={exportTableExcel}
                    className="gap-1"
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    <span className="hidden sm:inline">Excel</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={exportTablePDF}
                    className="gap-1"
                  >
                    <FileText className="h-4 w-4" />
                    <span className="hidden sm:inline">PDF</span>
                  </Button>
                </>
              )}
              {/* View Mode Toggle */}
              <div className="flex items-center border rounded-lg overflow-hidden">
                <Button
                  variant={viewMode === 'table' ? 'default' : 'ghost'}
                  size="sm"
                  className="rounded-none"
                  onClick={() => setViewMode('table')}
                >
                  <List className="h-4 w-4" />
                </Button>
                <Button
                  variant={viewMode === 'card' ? 'default' : 'ghost'}
                  size="sm"
                  className="rounded-none"
                  onClick={() => setViewMode('card')}
                >
                  <LayoutGrid className="h-4 w-4" />
                </Button>
              </div>
              <Dialog>
                <DialogTrigger asChild>
                  <Button variant="outline" size="sm" className="gap-2">
                    <BarChart3 className="h-4 w-4" />
                    Summary
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle className="text-gradient-primary">Visit Summary</DialogTitle>
                  </DialogHeader>
                  {summary ? (
                    <div className="space-y-4">
                      <div className="text-center p-4 bg-gradient-to-r from-primary/10 to-secondary/10 rounded-lg">
                        <div className="text-3xl font-bold text-gradient-primary">{summary.totalEntries}</div>
                        <div className="text-sm text-muted-foreground">Total Entries</div>
                      </div>

                      <div className="space-y-3">
                        <div>
                          <h4 className="font-semibold text-sm mb-2 text-gradient-secondary">By {labels.shops}</h4>
                          <div className="space-y-1">
                            {Object.entries(summary.byShop).map(([shop, count]) => (
                              <div key={shop} className="flex justify-between text-sm p-2 bg-muted/50 rounded">
                                <span>{shop}</span>
                                <span className="font-medium">{count}</span>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div>
                          <h4 className="font-semibold text-sm mb-2 text-gradient-secondary">By {labels.category}</h4>
                          <div className="space-y-1">
                            {Object.entries(summary.byCategory).map(([category, count]) => (
                              <div key={category} className="flex justify-between text-sm p-2 bg-muted/50 rounded">
                                <span>{category}</span>
                                <span className="font-medium">{count}</span>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div>
                          <h4 className="font-semibold text-sm mb-2 text-gradient-secondary">By {labels.size}</h4>
                          <div className="space-y-1">
                            {Object.entries(summary.bySize).map(([size, count]) => (
                              <div key={size} className="flex justify-between text-sm p-2 bg-muted/50 rounded">
                                <span>{size}</span>
                                <span className="font-medium">{count}</span>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div>
                          <h4 className="font-semibold text-sm mb-2 text-gradient-secondary">By {labels.customer_type}</h4>
                          <div className="space-y-1">
                            {Object.entries(summary.byCustomerType).map(([type, count]) => (
                              <div key={type} className="flex justify-between text-sm p-2 bg-muted/50 rounded">
                                <span>{type}</span>
                                <span className="font-medium">{count}</span>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div>
                          <h4 className="font-semibold text-sm mb-2 text-gradient-secondary">By Notes</h4>
                          <div className="space-y-1 max-h-48 overflow-y-auto">
                            {Object.entries(summary.byNotes)
                              .sort(([, a], [, b]) => b - a)
                              .map(([note, count]) => (
                                <div key={note} className="flex justify-between text-sm p-2 bg-muted/50 rounded gap-2">
                                  <span className="flex-1 truncate" title={note}>{note}</span>
                                  <span className="font-medium flex-shrink-0">{count}</span>
                                </div>
                              ))}
                          </div>
                        </div>
                      </div>

                      <div className="pt-4 border-t space-y-1 text-sm">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">From:</span>
                          <span className="font-medium">{summary.firstDate}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">To:</span>
                          <span className="font-medium">{summary.lastDate}</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-8 text-muted-foreground">
                      No visits found.
                    </div>
                  )}
                </DialogContent>
              </Dialog>
            </div>
          </div>
        </CardHeader>
        <CardContent className="min-w-0 overflow-hidden">
          {filteredEntries.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No entries found matching the selected filters.
            </div>
          ) : viewMode === 'table' ? (
            <div className="overflow-x-auto -mx-4 sm:-mx-6 px-4 sm:px-6">
              <div className="inline-block min-w-full align-middle">
                <Table className="min-w-[1100px]">
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      {isAdmin && (
                        <TableHead className="w-10 text-center">
                          <Checkbox
                            checked={selectedEntries.size === paginatedEntries.length && paginatedEntries.length > 0}
                            onCheckedChange={toggleSelectAll}
                          />
                        </TableHead>
                      )}
                      <TableHead className="w-14 text-center font-semibold text-primary whitespace-nowrap">S.NO</TableHead>
                      <TableHead className="font-semibold text-primary whitespace-nowrap min-w-[100px]">
                        <ColumnFilterDropdown
                          title="SHOP"
                          values={uniqueShopNames}
                          selectedFilters={tableShopFilters}
                          setFilters={setTableShopFilters}
                          sortKey="shop"
                        />
                      </TableHead>
                      <TableHead className="font-semibold text-primary whitespace-nowrap min-w-[100px]">
                        <ColumnFilterDropdown
                          title="CATEGORY"
                          values={uniqueCategoryNames}
                          selectedFilters={tableCategoryFilters}
                          setFilters={setTableCategoryFilters}
                          sortKey="category"
                        />
                      </TableHead>
                      <TableHead className="font-semibold text-primary whitespace-nowrap min-w-[80px]">
                        <ColumnFilterDropdown
                          title="SIZE"
                          values={uniqueSizeNames}
                          selectedFilters={tableSizeFilters}
                          setFilters={setTableSizeFilters}
                          sortKey="size"
                        />
                      </TableHead>
                      <TableHead className="font-semibold text-primary whitespace-nowrap min-w-[130px]">
                        <ColumnFilterDropdown
                          title="CUSTOMER TYPE"
                          values={uniqueCustomerTypeNames}
                          selectedFilters={tableCustomerTypeFilters}
                          setFilters={setTableCustomerTypeFilters}
                          sortKey="customerType"
                        />
                      </TableHead>
                      <TableHead className="font-semibold text-primary whitespace-nowrap min-w-[130px]">
                        REPORTER
                      </TableHead>
                      {customFields.map(cf => (
                        <TableHead key={cf.id} className="font-semibold text-primary whitespace-nowrap min-w-[100px]">
                          <div className="flex items-center">{cf.name.toUpperCase()}</div>
                        </TableHead>
                      ))}
                      <TableHead className="font-semibold text-primary whitespace-nowrap min-w-[150px] cursor-pointer" onClick={() => handleSort('notes')}>
                        <div className="flex items-center">
                          NOTES
                          {getSortIcon('notes')}
                        </div>
                      </TableHead>
                      <TableHead className="w-16 text-center font-semibold text-primary whitespace-nowrap">
                        IMAGE
                      </TableHead>
                      <TableHead className="min-w-[200px] text-center font-semibold text-primary whitespace-nowrap">
                        VOICE
                      </TableHead>
                      <TableHead className="font-semibold text-primary whitespace-nowrap min-w-[140px] cursor-pointer" onClick={() => handleSort('date')}>
                        <div className="flex items-center">
                          DATE AND TIME
                          {getSortIcon('date')}
                        </div>
                      </TableHead>
                      {phoneFields.length > 0 && (
                        <TableHead className="w-20 text-center font-semibold text-primary whitespace-nowrap">
                          FOLLOW-UP
                        </TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedEntries.map((entry, index) => (
                      <TableRow key={entry.id} className={`hover:bg-muted/30 ${selectedEntries.has(entry.id) ? 'bg-primary/5' : ''}`}>
                        {isAdmin && (
                          <TableCell className="text-center">
                            <Checkbox
                              checked={selectedEntries.has(entry.id)}
                              onCheckedChange={() => toggleSelectEntry(entry.id)}
                            />
                          </TableCell>
                        )}
                        <TableCell className="text-center font-medium">{(currentPage - 1) * pageSize + index + 1}</TableCell>
                        <TableCell className="font-medium whitespace-nowrap text-center">{entry.shops.name}</TableCell>
                        <TableCell className="whitespace-nowrap text-center">{entry.categories.name}</TableCell>
                        <TableCell className="text-center whitespace-nowrap">{entry.sizes.size}</TableCell>
                        <TableCell className="whitespace-nowrap text-center">{entry.customer_types?.name || 'N/A'}</TableCell>
                        <TableCell className="whitespace-nowrap text-center font-medium">{entry.employee_name || 'Unknown'}</TableCell>
                        {customFields.map(cf => (
                          <TableCell key={cf.id} className="whitespace-nowrap text-center">
                            {entry.customFieldValues?.[cf.id] || 'N/A'}
                          </TableCell>
                        ))}
                        <TableCell className="max-w-[200px]">
                          {entry.notes ? (
                            <NoteViewerModal notes={entry.notes} />
                          ) : (
                            <span className="text-muted-foreground text-xs">-</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {entry.gd_entry_images && entry.gd_entry_images.length > 0 && (
                            <ImageDisplay images={entry.gd_entry_images} />
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {entry.voice_note_url ? (
                            <VoiceNotePlayer voiceUrl={entry.voice_note_url} compact />
                          ) : (
                            <span className="text-muted-foreground text-xs">-</span>
                          )}
                        </TableCell>
                        <TableCell className="text-muted-foreground whitespace-nowrap text-center">
                          {formatDateTime(entry.created_at!)}
                        </TableCell>
                        {phoneFields.length > 0 && (
                          <TableCell className="text-center">
                            {(() => {
                              const ctx = buildFollowUpContext(entry);
                              return ctx
                                ? (
                                  <div className="flex items-center justify-center gap-1">
                                    <WhatsAppFollowUpButton context={ctx} entryId={entry.id} shopId={(entry as any).shop_id ?? null} />
                                    <CustomerProfileDialog phone={ctx.phone} />
                                  </div>
                                )

                                : <span className="text-muted-foreground text-xs">-</span>;
                            })()}
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Pagination Controls */}
              {tableFilteredEntries.length > 0 && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-4 pt-4 border-t">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <span>Show</span>
                    <Select value={pageSize.toString()} onValueChange={(v) => { setPageSize(Number(v)); setCurrentPage(1); }}>
                      <SelectTrigger className="w-20 min-h-11">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="10">10</SelectItem>
                        <SelectItem value="25">25</SelectItem>
                        <SelectItem value="50">50</SelectItem>
                      </SelectContent>
                    </Select>
                    <span>per page</span>
                  </div>

                  <div className="flex flex-wrap justify-center items-center gap-2">
                    <span className="text-sm text-muted-foreground">
                      {(currentPage - 1) * pageSize + 1}-{Math.min(currentPage * pageSize, tableFilteredEntries.length)} of {tableFilteredEntries.length}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCurrentPage(1)}
                        disabled={currentPage === 1}
                        className="min-h-11 min-w-11 px-2"
                      >
                        ««
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                        className="min-h-11 min-w-11 px-2"
                      >
                        «
                      </Button>
                      <span className="px-2 text-sm">
                        Page {currentPage} of {totalPages}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                        disabled={currentPage === totalPages}
                        className="min-h-11 min-w-11 px-2"
                      >
                        »
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCurrentPage(totalPages)}
                        disabled={currentPage === totalPages}
                        className="min-h-11 min-w-11 px-2"
                      >
                        »»
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredEntries.map((entry) => (
                <div key={entry.id} className="border rounded-lg p-3 sm:p-4 space-y-3 min-w-0">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1 sm:gap-2 min-w-0">
                      <Badge variant="outline" className="text-xs">{entry.shops.name}</Badge>
                      <Badge variant="secondary" className="text-xs">{entry.categories.name}</Badge>
                      <Badge variant="outline" className="text-xs">{entry.sizes.size}</Badge>
                      {customFields.map(cf => {
                        const val = entry.customFieldValues?.[cf.id];
                        return val ? (
                          <Badge key={cf.id} variant="secondary" className="text-xs">
                            {cf.name}: {val}
                          </Badge>
                        ) : null;
                      })}
                    </div>
                    <span className="text-xs sm:text-sm text-muted-foreground flex-shrink-0">
                      {formatTime12Hour(new Date(entry.created_at))}
                    </span>
                  </div>
                  <div className="text-sm min-w-0">
                    <span className="font-medium">Reporter:</span>{' '}
                    <span className="break-words">{entry.employee_name || 'Unknown'}</span>
                  </div>
                  <div className="text-sm min-w-0 tamil-content">
                    <span className="font-medium">Notes:</span>{' '}
                    <span className="break-words tamil">
                      {entry.notes}
                    </span>
                  </div>
                  {entry.voice_note_url && (
                    <div className="text-sm min-w-0">
                      <span className="font-medium">Voice Note:</span>
                      <div className="mt-2">
                        <VoiceNotePlayer voiceUrl={entry.voice_note_url} />
                      </div>
                    </div>
                  )}
                  {entry.gd_entry_images.length > 0 && (
                    <div className="text-sm min-w-0">
                      <span className="font-medium">Images:</span>
                      <div className="mt-2">
                        <ImageDisplay images={entry.gd_entry_images} />
                      </div>
                    </div>
                  )}
                  <VisitReplyButton entry={entry} />
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
};
